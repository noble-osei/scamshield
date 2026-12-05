import { AssessmentSchema } from '@scamshield/core';
import type { RawStoredResult, StoredResult } from './storage';

/**
 * Validates a stored result with core's `AssessmentSchema` before /result renders it (spec
 * web/0002). Kept in its own module so /result can load it on demand and /check never ships zod.
 * Anything invalid is treated as missing (AC-13).
 */
export function validateStored(raw: RawStoredResult): StoredResult | null {
  const assessment = AssessmentSchema.safeParse(raw.assessment);
  return assessment.success
    ? { content: raw.content, assessment: assessment.data, createdAt: raw.createdAt }
    : null;
}
