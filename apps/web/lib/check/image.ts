import {
  IMAGE_QUALITY,
  MAX_IMAGE_EDGE,
  MAX_IMAGE_FILE_BYTES,
  MAX_IMAGE_UPLOAD_BYTES,
  RETRY_IMAGE_EDGE,
} from './constants';
import { COPY } from './copy';

/**
 * Screenshot preparation (spec web/0003, AC-4/AC-5). Loaded with a dynamic `import()` only after a
 * person picks, drops or pastes an image, so none of it is in /check's first bundle. The original
 * file never leaves the browser: only the re-encoded copy does, and re-encoding drops its metadata.
 */

export type ImageKind = 'png' | 'jpeg' | 'webp';

/** Looks at the first bytes, not at `file.type` or the name (same signatures as the API route). */
export function sniffImageType(b: Uint8Array): ImageKind | null {
  if (
    b.length >= 8 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a
  ) {
    return 'png';
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (
    b.length >= 12 &&
    b[0] === 0x52 && // R
    b[1] === 0x49 && // I
    b[2] === 0x46 && // F
    b[3] === 0x46 && // F
    b[8] === 0x57 && // W
    b[9] === 0x45 && // E
    b[10] === 0x42 && // B
    b[11] === 0x50 // P
  ) {
    return 'webp';
  }
  return null;
}

/** Scales down so the long edge is at most `maxEdge`. Never scales up. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export type DecodedImage = {
  width: number;
  height: number;
  source: CanvasImageSource;
  close: () => void;
};

/** The browser pieces, injectable so tests can run with a fake canvas. */
export type ImageDeps = {
  decode: (file: Blob) => Promise<DecodedImage>;
  encode: (
    image: DecodedImage,
    width: number,
    height: number,
    type: 'image/webp' | 'image/jpeg',
    quality: number,
  ) => Promise<Blob | null>;
  readDataUrl: (blob: Blob) => Promise<string>;
};

export type PreparedImage = {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  /** Bytes after shrinking. */
  size: number;
};

export type PrepareResult = { ok: true; image: PreparedImage } | { ok: false; message: string };

export const browserDeps: ImageDeps = {
  async decode(file) {
    // `from-image` applies the EXIF orientation, so a phone photo of a screen isn't sideways.
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return {
      width: bitmap.width,
      height: bitmap.height,
      source: bitmap,
      close: () => bitmap.close(),
    };
  },
  encode(image, width, height, type, quality) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);
    if (type === 'image/jpeg') {
      // JPEG has no alpha; a transparent PNG would otherwise turn black.
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(image.source, 0, 0, width, height);
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  },
  readDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read'));
      reader.onerror = () => reject(reader.error ?? new Error('read'));
      reader.readAsDataURL(blob);
    });
  },
};

/** WebP at 0.85, JPEG when the browser can't encode WebP (it hands back another type). */
async function encodeOnce(
  deps: ImageDeps,
  image: DecodedImage,
  width: number,
  height: number,
): Promise<Blob | null> {
  const webp = await deps.encode(image, width, height, 'image/webp', IMAGE_QUALITY);
  if (webp && webp.type === 'image/webp') return webp;
  const jpeg = await deps.encode(image, width, height, 'image/jpeg', IMAGE_QUALITY);
  return jpeg && jpeg.type === 'image/jpeg' ? jpeg : null;
}

export async function prepareImage(
  file: Blob,
  deps: ImageDeps = browserDeps,
): Promise<PrepareResult> {
  if (file.size > MAX_IMAGE_FILE_BYTES) return { ok: false, message: COPY.imageTooBig };

  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  } catch {
    return { ok: false, message: COPY.imageUnreadable };
  }
  if (!sniffImageType(head)) return { ok: false, message: COPY.imageWrongType };

  let decoded: DecodedImage;
  try {
    decoded = await deps.decode(file);
  } catch {
    return { ok: false, message: COPY.imageUnreadable };
  }

  try {
    for (const edge of [MAX_IMAGE_EDGE, RETRY_IMAGE_EDGE]) {
      const { width, height } = fitWithin(decoded.width, decoded.height, edge);
      const blob = await encodeOnce(deps, decoded, width, height);
      if (!blob) return { ok: false, message: COPY.imageUnreadable };
      if (blob.size <= MAX_IMAGE_UPLOAD_BYTES) {
        const dataUrl = await deps.readDataUrl(blob);
        return { ok: true, image: { blob, dataUrl, width, height, size: blob.size } };
      }
    }
    return { ok: false, message: COPY.imageStillTooBig };
  } catch {
    return { ok: false, message: COPY.imageUnreadable };
  } finally {
    decoded.close();
  }
}
