import type { z } from 'zod';
import {
  AiReviewSchema,
  type AiAssessor,
  type AiExtraFlagSchema,
  type AiObserver,
  type AiRequest,
  type AiReview,
} from '../types';
import { buildUserPrompt } from './prompt';
import { ASSESS_SYSTEM_PROMPT } from './system-prompt';
import { locateQuote } from './quotes';
import { classifyProviderError } from './retry';

export const AI_TIMEOUT_MS = 10_000;
/** The fallback call is made only when at least this much of the assessor's cap is left. */
export const AI_FALLBACK_MIN_MS = 2_000;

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
  | { ok: true; review: AiReview; dropped: DroppedItem[]; provider?: string }
  | { ok: false; error: AiFailure; provider?: string };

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
  /**
   * One extra call on another model (and provider) after a provider error, only when at least
   * `AI_FALLBACK_MIN_MS` of `timeoutMs` is left. Never after a timeout or a schema error. The cap
   * does not grow: both calls share `timeoutMs`.
   */
  fallbackGenerate?: GenerateFn;
  /** Names reported to the observer for the first and the fallback call. */
  provider?: string;
  fallbackProvider?: string;
  /** indicatorId -> catalog `llmHint` (see `buildLlmHints`). */
  hints?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  /** Test seam for the clock. */
  now?: () => number;
  /** Test seam for the delimiter token. */
  nonce?: () => string;
  /** Debug sink for dropped items. Receives ids and reasons only, never content. */
  onDebug?: (dropped: DroppedItem) => void;
}

export interface SafeAiAssessor extends AiAssessor {
  /** Same as `assess` but returns a typed result and never throws. */
  assessSafe(req: AiRequest, observer?: AiObserver): Promise<AiAssessResult>;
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
  // Monotonic by default: a wall-clock step back must not grow the fallback's share of the cap.
  const now = options.now ?? (() => performance.now());
  const named = (provider: string | undefined): { provider?: string } =>
    provider ? { provider } : {};

  /** Tells the observer. Its failures are its own: they never count as a provider failure or reject the call. */
  function notify(
    observer: AiObserver | undefined,
    attempt: Parameters<NonNullable<AiObserver['onAttempt']>>[0],
  ): void {
    try {
      observer?.onAttempt?.(attempt);
    } catch {
      // Observers only log; ignore anything they throw.
    }
  }

  /** One model call under its own cap. Throws on any failure. */
  async function callOnce(
    generate: GenerateFn,
    req: AiRequest,
    prompt: string,
    capMs: number,
  ): Promise<unknown> {
    const controller = new AbortController();
    try {
      return await Promise.race([
        generate({
          instructions: ASSESS_SYSTEM_PROMPT,
          prompt,
          image: req.image,
          schema: AiReviewSchema,
          abortSignal: controller.signal,
        }),
        timeoutAfter(capMs, controller.signal),
      ]);
    } finally {
      controller.abort();
    }
  }

  async function assessSafe(req: AiRequest, observer?: AiObserver): Promise<AiAssessResult> {
    const prompt = buildUserPrompt(req, { nonce: nonce(), hints: options.hints });
    const began = now();
    let provider = options.provider;
    let raw: unknown;
    try {
      raw = await callOnce(options.generate, req, prompt, timeoutMs);
      notify(observer, { attempt: 1, ok: true, ...named(provider) });
    } catch (first) {
      const failure = classify(first);
      notify(observer, {
        attempt: 1,
        ok: false,
        ...named(provider),
        ...(failure.status !== undefined ? { status: failure.status } : {}),
      });
      const remaining = timeoutMs - (now() - began);
      if (
        !options.fallbackGenerate ||
        failure.code !== 'provider' ||
        remaining < AI_FALLBACK_MIN_MS
      ) {
        return { ok: false, error: failure, ...named(provider) };
      }
      provider = options.fallbackProvider;
      try {
        raw = await callOnce(options.fallbackGenerate, req, prompt, remaining);
        notify(observer, { attempt: 2, ok: true, ...named(provider) });
      } catch (second) {
        const secondFailure = classify(second);
        notify(observer, {
          attempt: 2,
          ok: false,
          ...named(provider),
          ...(secondFailure.status !== undefined ? { status: secondFailure.status } : {}),
        });
        return { ok: false, error: secondFailure, ...named(provider) };
      }
    }
    const parsed = AiReviewSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'schema', message: 'model output did not match the schema' },
        ...named(provider),
      };
    }
    const { review, dropped } = sanitize(parsed.data, req);
    for (const d of dropped) {
      try {
        options.onDebug?.(d);
      } catch {
        // Debug logging must not turn a valid review into a failure.
      }
    }
    return { ok: true, review, dropped, ...named(provider) };
  }

  return {
    assessSafe,
    async assess(req, observer) {
      const result = await assessSafe(req, observer);
      if (!result.ok) throw new AiAssessError(result.error);
      return result.review;
    },
  };
}
