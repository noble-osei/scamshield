import sharp from 'sharp';

export type SniffedImageType = 'image/png' | 'image/jpeg' | 'image/webp';

/** The image types we accept, decided from the first bytes only. The file name and declared type are ignored. */
export function sniffImageType(bytes: Uint8Array): SniffedImageType | undefined {
  const at = (i: number) => bytes[i];
  if (
    bytes.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => at(i) === b)
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  // RIFF????WEBP
  if (
    bytes.length >= 12 &&
    [0x52, 0x49, 0x46, 0x46].every((b, i) => at(i) === b) &&
    [0x57, 0x45, 0x42, 0x50].every((b, i) => at(8 + i) === b)
  ) {
    return 'image/webp';
  }
  return undefined;
}

/** Decompression bomb guard: sharp refuses to decode more pixels than this. */
export const MAX_INPUT_PIXELS = 40e6;
export const MAX_EDGE_PX = 2048;

export interface SanitizedImage {
  mimeType: 'image/webp';
  data: Uint8Array;
  width: number;
  height: number;
}

export type SanitizeResult = { ok: true; image: SanitizedImage } | { ok: false };

/**
 * Decodes the upload, applies the EXIF orientation, caps the long edge at 2048 px and re-encodes
 * it as WebP. sharp drops all metadata (EXIF, GPS, ICC, XMP) on output unless asked to keep it, and
 * everything stays in memory. Any decode failure (corrupt file, too many pixels) is `{ ok: false }`.
 */
export async function sanitizeImage(bytes: Uint8Array): Promise<SanitizeResult> {
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({ width: MAX_EDGE_PX, height: MAX_EDGE_PX, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    return {
      ok: true,
      image: {
        mimeType: 'image/webp',
        data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        width: info.width,
        height: info.height,
      },
    };
  } catch {
    return { ok: false };
  }
}
