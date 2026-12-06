import type { AssessmentCategory } from '@scamshield/core';

export const MAX_CHARS = 10_000;
export const COUNT_FROM = 9_000;

export const STORAGE_KEYS = {
  handoff: 'scamshield:handoff',
  result: 'scamshield:result',
  region: 'scamshield:region',
} as const;

export const CATEGORIES: ReadonlyArray<{ value: AssessmentCategory; label: string }> = [
  { value: 'message', label: 'Message' },
  { value: 'link', label: 'Link' },
  { value: 'job', label: 'Job offer' },
  { value: 'investment', label: 'Investment' },
  { value: 'other', label: 'Other' },
];

export type RegionOption = { code: string; name: string };

/** Used when a 429 arrives without a usable Retry-After header. */
export const DEFAULT_COOLDOWN_SECONDS = 60;
export const STEP_MS = 1_200;

/** Screenshot limits (spec web/0003, AC-4/AC-5). */
export const MAX_IMAGE_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_EDGE = 2048;
export const RETRY_IMAGE_EDGE = 1600;
/** Vercel refuses request bodies over 4.5 MB; stay under it with room for the text fields. */
export const MAX_IMAGE_UPLOAD_BYTES = 4 * 1024 * 1024;
export const IMAGE_QUALITY = 0.85;
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp';
