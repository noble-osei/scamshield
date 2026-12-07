import { createVisionTranscriber, VISION_RETRY, type ImageTranscriber } from '@scamshield/core';
import { resolveAiConfig } from './assessor';

/** One attempt gets 6 s (a 738x1080 Claude read hit the old 4 s cap on a cold start). */
export const TRANSCRIBE_TIMEOUT_MS = 6000;

/**
 * The whole step, with its one retry or fallback call, gets 8.5 s of the 20 s route limit (spec
 * _root/0002 AC-11: 8.5 s, link intel 3.5 s, then 4.5 s = 16.5 s). 8.5 - 6 - 0.4 s wait = 2.1 s, so
 * the fallback model still gets a turn after a first attempt that timed out. Wait and minimum stay core's.
 */
export const TRANSCRIBE_RETRY = { ...VISION_RETRY, totalBudgetMs: 8_500 } as const;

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
    ? createVisionTranscriber({
        ...config,
        timeoutMs: TRANSCRIBE_TIMEOUT_MS,
        retry: TRANSCRIBE_RETRY,
      })
    : undefined;
  if (!env) cached = { transcriber };
  return transcriber;
}

/** Test seam: forget the cached transcriber. */
export function resetTranscriberCache(): void {
  cached = undefined;
}
