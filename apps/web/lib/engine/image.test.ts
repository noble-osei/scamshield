import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { sanitizeImage, sniffImageType } from './image';

async function png(width = 40, height = 20) {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: '#336699' } })
      .png()
      .toBuffer(),
  );
}

/** A JPEG that carries GPS EXIF and an orientation tag, like a phone photo. */
async function jpegWithGps(width: number, height: number) {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: '#cc3333' } })
      .jpeg()
      .withExif({
        IFD0: { Make: 'PhoneCo' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '5/1 36/1 0/1', GPSLongitudeRef: 'W' },
      })
      .toBuffer(),
  );
}

/** A JPEG whose EXIF orientation says it must be rotated for display. */
async function jpegWithOrientation(width: number, height: number, orientation: number) {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: '#33cc33' } })
      .jpeg()
      .withMetadata({ orientation })
      .toBuffer(),
  );
}

describe('sniffImageType (AC-2)', () => {
  it('recognises PNG, JPEG and WebP from the bytes', async () => {
    expect(sniffImageType(await png())).toBe('image/png');
    expect(sniffImageType(await jpegWithGps(10, 10))).toBe('image/jpeg');
    const webp = new Uint8Array(
      await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } })
        .webp()
        .toBuffer(),
    );
    expect(sniffImageType(webp)).toBe('image/webp');
  });

  it('rejects GIF, PDF, text and truncated input', () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(sniffImageType(enc('GIF89a....'))).toBeUndefined();
    expect(sniffImageType(enc('%PDF-1.7\n'))).toBeUndefined();
    expect(sniffImageType(enc('hello world'))).toBeUndefined();
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e]))).toBeUndefined();
    expect(sniffImageType(new Uint8Array())).toBeUndefined();
    // RIFF but not WebP (e.g. a WAV)
    expect(sniffImageType(enc('RIFF\0\0\0\0WAVEfmt '))).toBeUndefined();
  });
});

describe('sanitizeImage (AC-4)', () => {
  it('re-encodes as WebP and strips EXIF and GPS', async () => {
    const input = await jpegWithGps(300, 200);
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const out = await sanitizeImage(input);
    if (!out.ok) throw new Error('expected ok');
    expect(out.image.mimeType).toBe('image/webp');
    expect(sniffImageType(out.image.data)).toBe('image/webp');
    const meta = await sharp(out.image.data).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(Buffer.from(out.image.data).includes(Buffer.from('PhoneCo'))).toBe(false);
  });

  it('applies the EXIF orientation before dropping it', async () => {
    const input = await jpegWithOrientation(300, 200, 6);
    expect((await sharp(input).metadata()).orientation).toBe(6);
    // Orientation 6 = rotate 90 degrees, so a 300x200 file displays as 200x300.
    const out = await sanitizeImage(input);
    if (!out.ok) throw new Error('expected ok');
    expect([out.image.width, out.image.height]).toEqual([200, 300]);
  });

  it('caps the long edge at 2048 px and never enlarges', async () => {
    const big = await sanitizeImage(await png(4000, 1000));
    if (!big.ok) throw new Error('expected ok');
    expect([big.image.width, big.image.height]).toEqual([2048, 512]);
    const small = await sanitizeImage(await png(40, 20));
    if (!small.ok) throw new Error('expected ok');
    expect([small.image.width, small.image.height]).toEqual([40, 20]);
  });

  it('fails on bytes that do not decode', async () => {
    const truncated = (await png(200, 200)).slice(0, 40);
    expect(await sanitizeImage(truncated)).toEqual({ ok: false });
    expect(await sanitizeImage(new TextEncoder().encode('not an image'))).toEqual({ ok: false });
  });

  it('refuses an image over the pixel limit (decompression bomb)', async () => {
    // 40e6 + 1 pixels of one colour: tiny as PNG, far over the limit once decoded.
    const bomb = new Uint8Array(
      await sharp({ create: { width: 6401, height: 6251, channels: 3, background: '#000' } })
        .png({ compressionLevel: 9 })
        .toBuffer(),
    );
    expect(await sanitizeImage(bomb)).toEqual({ ok: false });
  });
});
