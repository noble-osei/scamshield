import { describe, expect, it, vi } from 'vitest';
import { COPY } from './copy';
import {
  fitWithin,
  prepareImage,
  sniffImageType,
  type DecodedImage,
  type ImageDeps,
} from './image';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const WEBP = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];
const GIF = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0];

const fileOf = (head: number[], size = 100) =>
  new Blob([new Uint8Array([...head, ...new Array(Math.max(0, size - head.length)).fill(0)])], {
    type: 'image/png',
  });

function fakeDeps(opts: {
  width?: number;
  height?: number;
  /** Encoded size by `${type}@${long edge}`; default is small. */
  sizeFor?: (type: string, edge: number) => number;
  webp?: boolean;
  decodeFails?: boolean;
}) {
  const closed = vi.fn();
  const calls: Array<{ type: string; width: number; height: number; quality: number }> = [];
  const deps: ImageDeps = {
    decode: vi.fn(async () => {
      if (opts.decodeFails) throw new Error('bad');
      const d: DecodedImage = {
        width: opts.width ?? 4000,
        height: opts.height ?? 3000,
        source: {} as CanvasImageSource,
        close: closed,
      };
      return d;
    }),
    encode: vi.fn(async (_i, width, height, type, quality) => {
      calls.push({ type, width, height, quality });
      // A browser that can't encode WebP hands back another type.
      const actual = type === 'image/webp' && opts.webp === false ? 'image/png' : type;
      const size = opts.sizeFor?.(actual, Math.max(width, height)) ?? 1000;
      return new Blob([new Uint8Array(size)], { type: actual });
    }),
    readDataUrl: vi.fn(async (b) => `data:${b.type};base64,AAAA`),
  };
  return { deps, calls, closed };
}

describe('sniffImageType (AC-4)', () => {
  it('recognises PNG, JPEG and WebP by their first bytes', () => {
    expect(sniffImageType(new Uint8Array(PNG))).toBe('png');
    expect(sniffImageType(new Uint8Array(JPEG))).toBe('jpeg');
    expect(sniffImageType(new Uint8Array(WEBP))).toBe('webp');
  });
  it('refuses a GIF, text and short input', () => {
    expect(sniffImageType(new Uint8Array(GIF))).toBeNull();
    expect(sniffImageType(new TextEncoder().encode('hello world!'))).toBeNull();
    expect(sniffImageType(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });
});

describe('fitWithin (AC-5)', () => {
  it('scales the long edge down to the limit and keeps the ratio', () => {
    expect(fitWithin(4000, 3000, 2048)).toEqual({ width: 2048, height: 1536 });
    expect(fitWithin(1170, 5000, 2048)).toEqual({ width: 479, height: 2048 });
  });
  it('never scales up', () => {
    expect(fitWithin(800, 600, 2048)).toEqual({ width: 800, height: 600 });
  });
});

describe('prepareImage', () => {
  it('refuses a GIF renamed .png without decoding it (AC-4)', async () => {
    const { deps } = fakeDeps({});
    const r = await prepareImage(fileOf(GIF), deps);
    expect(r).toEqual({ ok: false, message: COPY.imageWrongType });
    expect(deps.decode).not.toHaveBeenCalled();
  });

  it('refuses a file over 5 MB before reading it (AC-4)', async () => {
    const { deps } = fakeDeps({});
    const r = await prepareImage(fileOf(PNG, 6 * 1024 * 1024), deps);
    expect(r).toEqual({ ok: false, message: COPY.imageTooBig });
    expect(deps.decode).not.toHaveBeenCalled();
  });

  it('shrinks a 4000x3000 photo to 2048 px wide as WebP 0.85 (AC-5)', async () => {
    const { deps, calls, closed } = fakeDeps({});
    const r = await prepareImage(fileOf(JPEG), deps);
    expect(r.ok).toBe(true);
    expect(calls).toEqual([{ type: 'image/webp', width: 2048, height: 1536, quality: 0.85 }]);
    if (r.ok) {
      expect(r.image).toMatchObject({ width: 2048, height: 1536, size: 1000 });
      expect(r.image.blob.type).toBe('image/webp');
      expect(r.image.dataUrl).toMatch(/^data:image\/webp;base64,/);
    }
    expect(closed).toHaveBeenCalled();
  });

  it('falls back to JPEG 0.85 when the browser cannot encode WebP (AC-5)', async () => {
    const { deps, calls } = fakeDeps({ webp: false });
    const r = await prepareImage(fileOf(PNG), deps);
    expect(calls.map((c) => c.type)).toEqual(['image/webp', 'image/jpeg']);
    expect(calls[1]!.quality).toBe(0.85);
    expect(r.ok && r.image.blob.type).toBe('image/jpeg');
  });

  it('retries at 1600 px when the result is over 4 MB (AC-5)', async () => {
    const big = 4 * 1024 * 1024 + 1;
    const { deps, calls } = fakeDeps({ sizeFor: (_t, edge) => (edge > 1600 ? big : 2000) });
    const r = await prepareImage(fileOf(PNG), deps);
    expect(calls.map((c) => Math.max(c.width, c.height))).toEqual([2048, 1600]);
    expect(r.ok && r.image.width).toBe(1600);
  });

  it('refuses when 1600 px is still over 4 MB (AC-5)', async () => {
    const { deps } = fakeDeps({ sizeFor: () => 5 * 1024 * 1024 });
    const r = await prepareImage(fileOf(PNG), deps);
    expect(r).toEqual({ ok: false, message: COPY.imageStillTooBig });
  });

  it('says so when the image cannot be decoded', async () => {
    const { deps } = fakeDeps({ decodeFails: true });
    const r = await prepareImage(fileOf(PNG), deps);
    expect(r).toEqual({ ok: false, message: COPY.imageUnreadable });
  });
});
