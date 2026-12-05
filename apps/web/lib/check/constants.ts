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

/**
 * Stand-in for the region list until `lib/engine/catalog.ts` (PTC-T06, spec 0001) lands; the
 * /check server page then builds `[{ code: 'global', name: 'Global' }, ...packs]` from the catalog.
 */
export const FALLBACK_REGIONS: RegionOption[] = [
  { code: 'global', name: 'Global' },
  { code: 'gh', name: 'Ghana' },
];

/** Used when a 429 arrives without a usable Retry-After header. */
export const DEFAULT_COOLDOWN_SECONDS = 60;
export const STEP_MS = 1_200;
