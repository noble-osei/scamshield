import { describe, expect, it } from 'vitest';
import { pngHeader } from './test-image';
import { HIGH_RES_LIMITS, readImageSize, resizedSize, STANDARD_LIMITS } from './image-size';

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe('readImageSize', () => {
  it('reads a PNG', () => {
    expect(readImageSize(pngHeader(1080, 2400))).toEqual({ width: 1080, height: 2400 });
  });

  it('reads a JPEG, skipping other segments before SOF0', () => {
    const jpeg = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe0,
      0x00,
      0x05,
      1,
      2,
      3, // APP0, length 5
      0xff,
      0xc0,
      0x00,
      0x11,
      8,
      ...[0x03, 0x20],
      ...[0x02, 0x58],
      3,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ]);
    expect(readImageSize(jpeg)).toEqual({ width: 600, height: 800 });
  });

  it('reads a lossy (VP8 ), lossless (VP8L) and extended (VP8X) WebP', () => {
    const riff = (kind: string, body: number[]) =>
      new Uint8Array([
        ...ascii('RIFF'),
        0,
        0,
        0,
        0,
        ...ascii('WEBP'),
        ...ascii(kind),
        0,
        0,
        0,
        0,
        ...body,
      ]);
    const vp8 = riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x40, 0x01, 0xf0, 0x00, 0, 0]);
    expect(readImageSize(vp8)).toEqual({ width: 320, height: 240 });
    const w = 800 - 1;
    const h = 600 - 1;
    const bits = w | (h << 14);
    const vp8l = riff('VP8L', [
      0x2f,
      bits & 255,
      (bits >> 8) & 255,
      (bits >> 16) & 255,
      (bits >>> 24) & 255,
      0,
      0,
      0,
    ]);
    expect(readImageSize(vp8l)).toEqual({ width: 800, height: 600 });
    const vp8x = riff('VP8X', [0, 0, 0, 0, 0x1f, 0x03, 0, 0x57, 0x02, 0, 0, 0]);
    expect(readImageSize(vp8x)).toEqual({ width: 800, height: 600 });
  });

  it('returns null for anything else', () => {
    expect(readImageSize(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(readImageSize(new Uint8Array(0))).toBeNull();
  });
});

describe('resizedSize', () => {
  it('leaves an image within the limits alone', () => {
    expect(resizedSize({ width: 1080, height: 2400 }, HIGH_RES_LIMITS)).toEqual({
      width: 1080,
      height: 2400,
    });
  });

  it('matches the documented standard-tier examples', () => {
    expect(resizedSize({ width: 1920, height: 1080 }, STANDARD_LIMITS)).toEqual({
      width: 1456,
      height: 819,
    });
    expect(resizedSize({ width: 1075, height: 1520 }, STANDARD_LIMITS)).toEqual({
      width: 924,
      height: 1307,
    });
  });

  it('downscales a large phone screenshot by the token limit on the high-res tier', () => {
    const r = resizedSize({ width: 4000, height: 8000 }, HIGH_RES_LIMITS);
    expect(Math.ceil(r.width / 28) * Math.ceil(r.height / 28)).toBeLessThanOrEqual(4784);
    expect(r.height).toBeLessThanOrEqual(2576);
    expect(r.width / r.height).toBeCloseTo(0.5, 2);
  });
});
