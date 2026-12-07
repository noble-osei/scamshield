import type { z } from 'zod';
import {
  AiReviewSchema,
  type AiAssessor,
  type AiExtraFlagSchema,
  type AiRequest,
  type AiReview,
} from '../types';
import { buildUserPrompt } from './prompt';
import { ASSESS_SYSTEM_PROMPT } from './system-prompt';
import { locateQuote } from './quotes';
import { classifyProviderError } from './retry';

export const AI_TIMEOUT_MS = 10_000;

export type AiFailureCode = 'timeout' | 'schema' | 'provider';

export interface AiFailure {
  code: AiFailureCode;
  /** Never contains user content. */
  message: string;
  /** The provider's HTTP status, when the failure carried one (503, 429...). */
  status?: number;
}

export interface DroppedItem {
  kind: 'extra-flag' | 'hit-review';
  /** Flag slug or indicator id. Never the quoted content. */
  id: string;
  reason: 'quote-not-in-input' | 'unknown-indicator' | 'duplicate';
}

export type AiAssessResult =
  { ok: true; review: AiReview; dropped: DroppedItem[] } | { ok: false; error: AiFailure };

/** Thrown by a `generate` implementation when the model output failed schema validation. */
export class AiSchemaError extends Error {
  constructor(message = 'model output did not match the schema') {
    super(message);
    this.name = 'AiSchemaError';
  }
}

/** Thrown by `AiAssessor.assess` on failure so `analyze()` can degrade. Carries no user content. */
export class AiAssessError extends Error {
  readonly code: AiFailureCode;
  readonly status?: number;
  constructor(failure: AiFailure) {
    super(`${failure.code}: ${failure.message}`);
    this.name = 'AiAssessError';
    this.code = failure.code;
    if (failure.status !== undefined) this.status = failure.status;
  }
}

export interface GenerateArgs {
  instructions: string;
  prompt: string;
  image?: AiRequest['image'];
  schema: typeof AiReviewSchema;
  abortSignal: AbortSignal;
}

/** Returns the model's structured output (unvalidated is fine; the assessor re-validates). */
export type GenerateFn = (args: GenerateArgs) => Promise<unknown>;

export interface CreateAiAssessorOptions {
  /** The SDK call, injected so tests run offline. See `createGoogleGenerate`. */
  generate: GenerateFn;
  /** indicatorId -> catalog `llmHint` (see `buildLlmHints`). */
  hints?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  /** Test seam for the delimiter token. */
  nonce?: () => string;
  /** Debug sink for dropped items. Receives ids and reasons only, never content. */
  onDebug?: (dropped: DroppedItem) => void;
}

export interface SafeAiAssessor extends AiAssessor {
  /** Same as `assess` but returns a typed result and never throws. */
  assessSafe(req: AiRequest): Promise<AiAssessResult>;
}

type ExtraFlag = z.infer<typeof AiExtraFlagSchema>;

function timeoutAfter(ms: number, signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const t = setTimeout(() => reject(new TimeoutError()), ms);
    signal.addEventListener('abort', () => clearTimeout(t), { once: true });
  });
}

class TimeoutError extends Error {
  constructor() {
    super('timeout');
    this.name = 'TimeoutError';
  }
}

function classify(err: unknown): AiFailure {
  if (err instanceof TimeoutError) return { code: 'timeout', message: 'the AI call timed out' };
  if (err instanceof AiSchemaError) return { code: 'schema', message: err.message };
  const name = err instanceof Error ? err.name : 'unknown';
  if (name === 'AbortError' || name === 'TimeoutError') {
    return { code: 'timeout', message: 'the AI call timed out' };
  }
  const { status } = classifyProviderError(err);
  return {
    code: 'provider',
    message: `the AI provider call failed (${name})`,
    ...(status !== undefined ? { status } : {}),
  };
}

/** Keeps only flags whose quotes all occur in the input, replacing each quote with the exact original slice. */
function verifyFlags(
  flags: ExtraFlag[],
  text: string,
  dropped: DroppedItem[],
): AiReview['extraFlags'] {
  const kept: AiReview['extraFlags'] = [];
  const seen = new Set<string>();
  for (const flag of flags) {
    if (seen.has(flag.slug)) {
      dropped.push({ kind: 'extra-flag', id: flag.slug, reason: 'duplicate' });
      continue;
    }
    const located = flag.quotes.map((q) => locateQuote(text, q));
    if (located.some((l) => l === null)) {
      dropped.push({ kind: 'extra-flag', id: flag.slug, reason: 'quote-not-in-input' });
      continue;
    }
    seen.add(flag.slug);
    const quotes = located.flatMap((l) => (l ? [l.text] : []));
    kept.push({ ...flag, quotes: quotes as [string, ...string[]] });
  }
  return kept;
}

function sanitize(review: AiReview, req: AiRequest): { review: AiReview; dropped: DroppedItem[] } {
  const dropped: DroppedItem[] = [];
  const known = new Set(req.ruleHits.map((h) => h.indicatorId));
  const seen = new Set<string>();
  const hitReviews: AiReview['hitReviews'] = [];
  for (const r of review.hitReviews) {
    if (!known.has(r.indicatorId)) {
      dropped.push({ kind: 'hit-review', id: r.indicatorId, reason: 'unknown-indicator' });
    } else if (seen.has(r.indicatorId)) {
      dropped.push({ kind: 'hit-review', id: r.indicatorId, reason: 'duplicate' });
    } else {
      seen.add(r.indicatorId);
      hitReviews.push(r);
    }
  }
  // P1 is text-only: with no text there is nothing to quote against, so AI-only flags are dropped.
  const extraFlags = verifyFlags(review.extraFlags, req.text ?? '', dropped);
  return { review: { ...review, hitReviews, extraFlags }, dropped };
}

export function createAiAssessor(options: CreateAiAssessorOptions): SafeAiAssessor {
  const timeoutMs = options.timeoutMs ?? AI_TIMEOUT_MS;
  const nonce = options.nonce ?? (() => globalThis.crypto.randomUUID());

  async function assessSafe(req: AiRequest): Promise<AiAssessResult> {
    const controller = new AbortController();
    try {
      const raw = await Promise.race([
        options.generate({
          instructions: ASSESS_SYSTEM_PROMPT,
          prompt: buildUserPrompt(req, { nonce: nonce(), hints: options.hints }),
          image: req.image,
          schema: AiReviewSchema,
          abortSignal: controller.signal,
        }),
        timeoutAfter(timeoutMs, controller.signal),
      ]);
      const parsed = AiReviewSchema.safeParse(raw);
      if (!parsed.success) {
        return {
          ok: false,
          error: { code: 'schema', message: 'model output did not match the schema' },
        };
      }
      const { review, dropped } = sanitize(parsed.data, req);
      for (const d of dropped) options.onDebug?.(d);
      return { ok: true, review, dropped };
    } catch (err) {
      return { ok: false, error: classify(err) };
    } finally {
      controller.abort();
    }
  }

  return {
    assessSafe,
    async assess(req) {
      const result = await assessSafe(req);
      if (!result.ok) throw new AiAssessError(result.error);
      return result.review;
    },
  };
}
