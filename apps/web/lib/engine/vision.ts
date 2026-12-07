import { createGoogleTranscriber, VISION_RETRY, type ImageTranscriber } from '@scamshield/core';

/** One attempt gets 4 s; the whole step, with its one retry, 6 s of the 15 s budget (spec _root/0002 AC-11: 6 s, link intel 3.5 s, then 4.5 s). */
export const TRANSCRIBE_TIMEOUT_MS = 4000;

type Env = Readonly<Record<string, string | undefined>>;

let cached: { transcriber: ImageTranscriber | undefined } | undefined;

/**
 * Builds the screenshot reader from the same env as the assessor (same key, same AI_MODEL).
 * `undefined` when AI is not configured: an image check then cannot be read (AC-9). The assessor
 * already logs the one time "ai_not_configured" warning, so this stays quiet.
 */
export function getTranscriber(env?: Env): ImageTranscriber | undefined {
  if (!env && cached) return cached.transcriber;
  const source = env ?? process.env;
  const apiKey = source.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  const model = source.AI_MODEL?.trim();
  const fallbackModel = source.AI_FALLBACK_MODEL?.trim();
  const transcriber =
    source.AI_PROVIDER === 'google' && apiKey && model
      ? createGoogleTranscriber({
          apiKey,
          model,
          // The SDK's own retries stay off: core makes the one controlled retry.
          maxRetries: 0,
          timeoutMs: TRANSCRIBE_TIMEOUT_MS,
          retry: VISION_RETRY,
          ...(fallbackModel ? { fallbackModel } : {}),
        })
      : undefined;
  if (!env) cached = { transcriber };
  return transcriber;
}

/** Test seam: forget the cached transcriber. */
export function resetTranscriberCache(): void {
  cached = undefined;
}
