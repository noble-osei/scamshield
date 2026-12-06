import type { StoredResult } from './storage';
import { submitCheck, type SubmitResult } from './submit';

/** Decodes a validated base64 data URL (webp or jpeg) back into a Blob. */
export function dataUrlToBlob(dataUrl: string): Blob | null {
  const m = /^data:(image\/(?:webp|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!m) return null;
  try {
    const bin = atob(m[2]!);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m[1]! });
  } catch {
    return null;
  }
}

/**
 * "Check again" on an expired result (spec web/0004, AC-9): resubmits what was checked, with the
 * same region and category, and the stored screenshot when there was one.
 */
export function recheck(
  stored: StoredResult,
  signal?: AbortSignal,
  fetchImpl?: Parameters<typeof submitCheck>[3],
): Promise<SubmitResult> {
  const image = stored.image ? dataUrlToBlob(stored.image.dataUrl) : null;
  return submitCheck(
    stored.content,
    stored.assessment.region,
    stored.assessment.category,
    fetchImpl,
    signal,
    image ?? undefined,
  );
}
