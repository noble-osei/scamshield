import { createVisionTranscriber, VISION_RETRY, type ImageTranscriber } from '@scamshield/core';
import { resolveAiConfig } from './assessor';

/** One attempt gets 4 s; the whole step, with its one retry, 6 s of the 15 s budget (spec _root/0002 AC-11: 6 s, link intel 3.5 s, then 4.5 s). */
export const TRANSCRIBE_TIMEOUT_MS = 4000;

type Env = Readonly<Record<string, string | undefined>>;

let cached: { transcriber: ImageTranscriber | undefined } | undefined;

/**
 * Builds the screenshot reader from the same env as the assessor (same provider, model and fallback).
 * `undefined` when AI is not configured: an image check then cannot be read (AC-9). The assessor
 * already logs the one time "ai_not_configured" warning, so this stays quiet.
 */
export function getTranscriber(env?: Env): ImageTranscriber | undefined {
  if (!env && cached) return cached.transcriber;
  const source = env ?? process.env;
  const config = resolveAiConfig(source);
  const transcriber = config
    ? createVisionTranscriber({ ...config, timeoutMs: TRANSCRIBE_TIMEOUT_MS, retry: VISION_RETRY })
    : undefined;
  if (!env) cached = { transcriber };
  return transcriber;
}

/** Test seam: forget the cached transcriber. */
export function resetTranscriberCache(): void {
  cached = undefined;
}
