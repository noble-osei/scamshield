import { AssessmentSchema } from '@scamshield/core';
import type { RawStoredResult, StoredImage, StoredResult } from './storage';

/**
 * Validates a stored result with core's `AssessmentSchema` before /result renders it (spec
 * web/0002). Kept in its own module so /result can load it on demand and /check never ships zod.
 * Anything invalid is treated as missing (AC-13).
 */
const DATA_URL = /^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

/**
 * A stored screenshot is only used when it is a base64 WebP or JPEG data URL with sane sizes (spec
 * web/0003, security model), so a tampered value can't inject markup. An invalid one is dropped;
 * the result itself still shows.
 */
export function validateImage(value: unknown): StoredImage | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.dataUrl !== 'string' || !DATA_URL.test(v.dataUrl)) return null;
  const { width, height } = v;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 4096 ||
    height > 4096
  ) {
    return null;
  }
  return { dataUrl: v.dataUrl, width, height };
}

export function validateStored(raw: RawStoredResult): StoredResult | null {
  const assessment = AssessmentSchema.safeParse(raw.assessment);
  if (!assessment.success) return null;
  const image = raw.image === undefined ? null : validateImage(raw.image);
  return {
    content: raw.content,
    assessment: assessment.data,
    createdAt: raw.createdAt,
    ...(image ? { image } : {}),
    ...(raw.imageOmitted === true || (raw.image !== undefined && !image)
      ? { imageOmitted: true as const }
      : {}),
  };
}
