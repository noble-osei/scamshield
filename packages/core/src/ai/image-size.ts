// Pure helpers for Claude's pixel coordinates (spec _root/0002): read the image size from its header
// (PNG, JPEG, WebP) and work out the size Claude actually looks at. No decoding, no dependencies.

export interface ImageSize {
  width: number;
  height: number;
}

const u16be = (b: Uint8Array, i: number): number => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u32be = (b: Uint8Array, i: number): number =>
  (((b[i] ?? 0) << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)) >>> 0;
const u24le = (b: Uint8Array, i: number): number =>
  (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8) | ((b[i + 2] ?? 0) << 16);
const ascii = (b: Uint8Array, i: number, n: number): string =>
  String.fromCharCode(...Array.from(b.subarray(i, i + n)));

function pngSize(b: Uint8Array): ImageSize | null {
  if (b.length < 24 || u32be(b, 0) !== 0x89504e47 || ascii(b, 12, 4) !== 'IHDR') return null;
  return { width: u32be(b, 16), height: u32be(b, 20) };
}

function jpegSize(b: Uint8Array): ImageSize | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = b[i + 1] ?? 0;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    // Markers without a length: standalone (RSTn, TEM, SOI, EOI).
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8) || marker === 0xd9) {
      i += 2;
      continue;
    }
    // SOF0..SOF15 except DHT (C4), JPG (C8), DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { width: u16be(b, i + 7), height: u16be(b, i + 5) };
    }
    i += 2 + u16be(b, i + 2);
  }
  return null;
}

function webpSize(b: Uint8Array): ImageSize | null {
  if (b.length < 25 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null;
  const kind = ascii(b, 12, 4);
  if (kind === 'VP8X' && b.length >= 30)
    return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  if (kind === 'VP8L' && b[20] === 0x2f) {
    const bits = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === 'VP8 ' && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return {
      width: ((b[26] ?? 0) | ((b[27] ?? 0) << 8)) & 0x3fff,
      height: ((b[28] ?? 0) | ((b[29] ?? 0) << 8)) & 0x3fff,
    };
  }
  return null;
}

/** Width and height in pixels, or null when the header is not a PNG, JPEG or WebP we can read. */
export function readImageSize(data: Uint8Array): ImageSize | null {
  const size = pngSize(data) ?? jpegSize(data) ?? webpSize(data);
  return size && size.width > 0 && size.height > 0 ? size : null;
}

export interface ImageLimits {
  /** Longest side, in pixels, after padding to a multiple of 28. */
  maxEdge: number;
  /** Visual tokens: ceil(w/28) * ceil(h/28). */
  maxTokens: number;
}

/** Claude 4.7 and later (Haiku 5.5 included). Source: Anthropic vision-coordinates docs. */
export const HIGH_RES_LIMITS: ImageLimits = { maxEdge: 2576, maxTokens: 4784 };
/** Every earlier model. */
export const STANDARD_LIMITS: ImageLimits = { maxEdge: 1568, maxTokens: 1568 };

/** Python's round(): exact halves go to the even neighbour, as the API does. */
function roundHalfEven(n: number): number {
  const floor = Math.floor(n);
  const diff = n - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

const cells = (n: number): number => Math.ceil(n / 28);

/**
 * The size Claude resizes an image to (before padding). Coordinates it returns are pixels of this
 * size. An image within the limits is not resized. Port of the documented `resized_size`.
 */
export function resizedSize(size: ImageSize, limits: ImageLimits): ImageSize {
  const fits = (w: number, h: number): boolean =>
    cells(w) * 28 <= limits.maxEdge &&
    cells(h) * 28 <= limits.maxEdge &&
    cells(w) * cells(h) <= limits.maxTokens;
  if (fits(size.width, size.height)) return size;
  if (size.height > size.width) {
    const swapped = resizedSize({ width: size.height, height: size.width }, limits);
    return { width: swapped.height, height: swapped.width };
  }
  const aspect = size.width / size.height;
  let lo = 1; // always fits
  let hi = size.width; // never fits
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid, Math.max(roundHalfEven(mid / aspect), 1))) lo = mid;
    else hi = mid;
  }
  return { width: lo, height: Math.max(roundHalfEven(lo / aspect), 1) };
}
