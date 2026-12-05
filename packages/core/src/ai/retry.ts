// Free-tier friendliness for the AI call: pace requests, retry 429/503 with backoff (honouring the
// server's retry delay), fail fast on a wrong model id. Pure: the clock and sleep are injected, and
// nothing here reads the environment.
import type { GenerateFn } from './assessor';

export type ProviderFailureKind = 'rate-limit' | 'unavailable' | 'not-found' | 'other';

export interface ProviderFailure {
  kind: ProviderFailureKind;
  status?: number;
  /** The server's own "retry in N seconds", when it sent one. */
  retryDelayMs?: number;
}

const DURATION = /^(\d+(?:\.\d+)?)s$/;

/** Parses Gemini's RetryInfo ("35s"), a retry-after header (seconds), or "retry in 35.2s" text. */
export function parseRetryDelayMs(input: {
  body?: string;
  headers?: Record<string, string>;
  message?: string;
}): number | undefined {
  if (input.body) {
    try {
      const parsed: unknown = JSON.parse(input.body);
      const details = (parsed as { error?: { details?: unknown } }).error?.details;
      if (Array.isArray(details)) {
        for (const d of details as { '@type'?: string; retryDelay?: string }[]) {
          const m = d['@type']?.endsWith('RetryInfo') ? DURATION.exec(d.retryDelay ?? '') : null;
          if (m?.[1]) return Math.ceil(Number(m[1]) * 1000);
        }
      }
    } catch {
      /* not JSON */
    }
  }
  const header = input.headers?.['retry-after'];
  if (header !== undefined && /^\d+(?:\.\d+)?$/.test(header))
    return Math.ceil(Number(header) * 1000);
  const text = /retry in (\d+(?:\.\d+)?)s/i.exec(input.message ?? '');
  return text?.[1] ? Math.ceil(Number(text[1]) * 1000) : undefined;
}

interface ErrorLike {
  statusCode?: unknown;
  status?: unknown;
  responseBody?: unknown;
  responseHeaders?: unknown;
  message?: unknown;
  lastError?: unknown;
  cause?: unknown;
}

/** Finds the HTTP error inside an SDK error (the SDK wraps it in a RetryError: `lastError`). */
export function classifyProviderError(err: unknown): ProviderFailure {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    const e = current as ErrorLike;
    const status = typeof e.statusCode === 'number' ? e.statusCode : e.status;
    if (typeof status === 'number') {
      const retryDelayMs = parseRetryDelayMs({
        body: typeof e.responseBody === 'string' ? e.responseBody : undefined,
        headers:
          e.responseHeaders && typeof e.responseHeaders === 'object'
            ? (e.responseHeaders as Record<string, string>)
            : undefined,
        message: typeof e.message === 'string' ? e.message : undefined,
      });
      const kind: ProviderFailureKind =
        status === 429
          ? 'rate-limit'
          : status === 503
            ? 'unavailable'
            : status === 404
              ? 'not-found'
              : 'other';
      return { kind, status, ...(retryDelayMs !== undefined ? { retryDelayMs } : {}) };
    }
    current = e.lastError ?? e.cause;
  }
  return { kind: 'other' };
}

/** Thrown on a 404: the configured model id does not exist. Never retried. */
export class ModelNotFoundError extends Error {
  // No parameter property: the eval script runs this file with Node's type stripping.
  readonly model: string;
  constructor(model: string) {
    super(
      `The AI model "${model}" was not found (404). Copy the current Flash model id from Google AI Studio into AI_MODEL (see docs/env.md).`,
    );
    this.name = 'ModelNotFoundError';
    this.model = model;
  }
}

export interface RetryEvent {
  attempt: number;
  delayMs: number;
  failure: ProviderFailure;
}

export interface RetryOptions {
  /** Retries after the first attempt. Default 3. */
  maxRetries?: number;
  /** Backoff without a server delay: base * 2^(attempt-1), capped. Default 4 s, cap 60 s. */
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** A server delay longer than this (a daily quota says hours) is not waited for. Default 120 s. */
  maxServerDelayMs?: number;
  /** Should stop early (rejecting) when `signal` aborts, so a cancelled item leaves no timer behind. */
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** For the not-found message. */
  model: string;
  onRetry?: (event: RetryEvent) => void;
  onGiveUp?: (failure: ProviderFailure, reason: 'retries-exhausted' | 'delay-too-long') => void;
}

/** Retries `fn` on 429/503. 404 throws `ModelNotFoundError` at once; other errors pass through. */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions,
  signal?: AbortSignal,
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const base = options.baseDelayMs ?? 4_000;
  const cap = options.maxDelayMs ?? 60_000;
  const maxServer = options.maxServerDelayMs ?? 120_000;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      const failure = classifyProviderError(err);
      if (failure.kind === 'not-found') throw new ModelNotFoundError(options.model);
      if (failure.kind !== 'rate-limit' && failure.kind !== 'unavailable') throw err;
      if (attempt >= maxRetries) {
        options.onGiveUp?.(failure, 'retries-exhausted');
        throw err;
      }
      if (failure.retryDelayMs !== undefined && failure.retryDelayMs > maxServer) {
        options.onGiveUp?.(failure, 'delay-too-long');
        throw err;
      }
      const delayMs = failure.retryDelayMs ?? Math.min(base * 2 ** attempt, cap);
      options.onRetry?.({ attempt: attempt + 1, delayMs, failure });
      await options.sleep(delayMs, signal);
      signal?.throwIfAborted();
    }
  }
}

/**
 * Spaces call starts at least 60000/rpm ms apart. The next slot is measured from when the wait
 * actually ended (timers can resume late), and concurrent callers are served one at a time.
 */
export function createThrottle(options: {
  rpm: number;
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
}): (signal?: AbortSignal) => Promise<void> {
  if (!Number.isFinite(options.rpm) || !(options.rpm > 0))
    throw new RangeError('rpm must be a finite number greater than 0');
  const interval = 60_000 / options.rpm;
  let nextAt = 0;
  let queue: Promise<void> = Promise.resolve();
  return (signal) => {
    const turn = queue.then(async () => {
      // A cancelled caller gives up its turn without moving the schedule for the others.
      signal?.throwIfAborted();
      const wait = nextAt - options.now();
      if (wait > 0) await options.sleep(wait, signal);
      signal?.throwIfAborted();
      nextAt = options.now() + interval;
    });
    queue = turn.catch(() => undefined);
    return turn;
  };
}

export interface FreeTierOptions extends RetryOptions {
  rpm: number;
  now: () => number;
}

/** Wraps a `generate` so every attempt (including retries) is paced and 429/503 are retried. */
export function withFreeTierLimits(generate: GenerateFn, options: FreeTierOptions): GenerateFn {
  const wait = createThrottle({ rpm: options.rpm, now: options.now, sleep: options.sleep });
  return (args) =>
    withRetry(
      async () => {
        await wait(args.abortSignal);
        return generate(args);
      },
      options,
      args.abortSignal,
    );
}
