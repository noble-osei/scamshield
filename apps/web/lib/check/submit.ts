import type { Assessment, AssessmentCategory } from '@scamshield/core';
import { COPY } from './copy';
import { DEFAULT_COOLDOWN_SECONDS } from './constants';
import { classifyInput } from './smart-input';

export type CheckRequest = { text: string } | { url: string };

export type SubmitResult =
  | { ok: true; content: string; assessment: Assessment }
  | { ok: false; kind: 'http'; status: number; message: string; retryAfterSeconds?: number }
  | { ok: false; kind: 'network'; message: string };

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export function buildRequestBody(
  raw: string,
  region: string,
  category?: AssessmentCategory,
): Record<string, string> {
  const input = classifyInput(raw);
  return {
    ...(input.kind === 'url' ? { url: input.url } : { text: input.text }),
    region,
    ...(category ? { category } : {}),
  };
}

/** Seconds from a Retry-After header; falls back when absent or not a positive number. */
export function parseRetryAfter(header: string | null): number {
  const n = Number(header);
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : DEFAULT_COOLDOWN_SECONDS;
}

/**
 * Posts one check. `content` in the result is the one field that was sent, verbatim, because
 * evidence offsets index that exact string. User content never goes in a URL or a log.
 */
export async function submitCheck(
  raw: string,
  region: string,
  category: AssessmentCategory | undefined,
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
  signal?: AbortSignal,
): Promise<SubmitResult> {
  const body = buildRequestBody(raw, region, category);
  const content = 'url' in body ? body.url! : body.text!;
  let res: Response;
  try {
    res = await fetchImpl('/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch {
    return { ok: false, kind: 'network', message: COPY.networkError };
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }

  if (!res.ok) {
    const message = errorMessage(json) ?? COPY.genericError;
    return {
      ok: false,
      kind: 'http',
      status: res.status,
      message,
      ...(res.status === 429
        ? { retryAfterSeconds: parseRetryAfter(res.headers.get('retry-after')) }
        : {}),
    };
  }

  if (!looksLikeAssessment(json)) {
    return { ok: false, kind: 'http', status: res.status, message: COPY.unreadableResult };
  }
  // The route guarantees the shape (spec 0001, AC-1); /result runs the full schema before rendering.
  return { ok: true, content, assessment: json };
}

/** Cheap shape guard so /check doesn't ship the zod schema; the full check happens on /result. */
function looksLikeAssessment(json: unknown): json is Assessment {
  if (typeof json !== 'object' || json === null) return false;
  const a = json as Record<string, unknown>;
  return (
    (a.risk === 'low' || a.risk === 'suspicious' || a.risk === 'high') &&
    typeof a.summary === 'string' &&
    typeof a.id === 'string' &&
    Array.isArray(a.flags) &&
    Array.isArray(a.recommendations) &&
    typeof a.engine === 'object' &&
    a.engine !== null
  );
}

function errorMessage(json: unknown): string | undefined {
  if (typeof json !== 'object' || json === null || !('error' in json)) return undefined;
  const err = (json as { error: unknown }).error;
  if (typeof err !== 'object' || err === null || !('message' in err)) return undefined;
  const m = (err as { message: unknown }).message;
  return typeof m === 'string' && m ? m : undefined;
}
