import {
  analyze as coreAnalyze,
  AssessmentSchema,
  ImageUnreadableError,
  TranscriptionFailedError,
  type AiAssessor,
  type ImageTranscriber,
} from '@scamshield/core';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { catalog, regions } from '../../../lib/engine/catalog';
import { sniffImageType } from '../../../lib/engine/image';
import type { Guard, GuardOutcome } from './guard';
import { createAnalyzeHandler } from './handler';
import { ERROR_MESSAGE, IMAGE_ERROR_MESSAGE, MAX_IMAGE_BYTES } from './schema';

const SECRET_TEXT = 'SECRET-PASTE-4412 send your MoMo PIN now';
const SECRET_NAME = 'secret-file-name.png';

async function png(width = 60, height = 40) {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: '#336699' } })
      .png()
      .toBuffer(),
  );
}

async function jpegWithGps() {
  return new Uint8Array(
    await sharp({ create: { width: 120, height: 80, channels: 3, background: '#cc3333' } })
      .jpeg()
      .withExif({
        IFD0: { Make: 'PhoneCo' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '5/1 36/1 0/1', GPSLongitudeRef: 'W' },
      })
      .toBuffer(),
  );
}

// Built once: the request helpers below are synchronous.
const PNG = await png(60, 40);

function upload(build: (f: FormData) => void, headers: Record<string, string> = {}): Request {
  const form = new FormData();
  build(form);
  return new Request('http://localhost/api/analyze', { method: 'POST', body: form, headers });
}

const imageFile = (data: Uint8Array, name = 'shot.png', type = 'image/png') =>
  new File([data as BlobPart], name, { type });

function setup(opts: { guard?: GuardOutcome; analyze?: typeof coreAnalyze; ai?: AiAssessor } = {}) {
  const log = vi.fn();
  const guard = vi.fn<Guard>(async () => opts.guard ?? { kind: 'allow' });
  const analyzeSpy = vi.fn<typeof coreAnalyze>(
    opts.analyze ??
      // Stands in for core's transcribe step: the image is dropped and a made up transcript is used.
      (async (input, deps) =>
        coreAnalyze(
          { ...input, text: input.text ?? 'Pay now to claim your prize', image: undefined },
          deps,
        )),
  );
  const vision: ImageTranscriber = { transcribe: vi.fn() };
  const getAssessor = vi.fn<(kind?: 'text' | 'image') => AiAssessor | undefined>(() => opts.ai);
  const handle = createAnalyzeHandler({
    guard,
    getAssessor,
    getTranscriber: () => vision,
    catalog,
    regions,
    log,
    analyze: analyzeSpy,
  });
  return { handle, log, guard, analyzeSpy, vision, getAssessor };
}

describe('multipart image upload (AC-1, AC-2, AC-4)', () => {
  it('accepts a PNG renamed .jpg and declared as image/jpeg: the bytes decide', async () => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(
      upload((f) => {
        f.set('image', imageFile(PNG, 'photo.jpg', 'image/jpeg'));
        f.set('text', 'hello there');
      }),
    );
    expect(res.status).toBe(200);
    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    const image = analyzeSpy.mock.calls[0]![0].image!;
    expect(image.mimeType).toBe('image/webp');
    expect(sniffImageType(image.data)).toBe('image/webp');
  });

  it('passes the transcriber and the text fields to analyze, and asks for the image assessor', async () => {
    const { handle, analyzeSpy, vision, getAssessor } = setup();
    await handle(
      upload((f) => {
        f.set('image', imageFile(PNG));
        f.set('text', 'see attached');
        f.set('category', 'job');
        f.set('region', 'gh');
      }),
    );
    const [input, deps] = analyzeSpy.mock.calls[0]!;
    expect(input).toMatchObject({ text: 'see attached', category: 'job' });
    expect(deps.vision).toBe(vision);
    expect(deps.region?.code).toBe('gh');
    expect(getAssessor).toHaveBeenCalledWith('image');
  });

  it('JSON requests still ask for the text assessor and send no image', async () => {
    const { handle, analyzeSpy, getAssessor } = setup();
    const res = await handle(
      new Request('http://localhost/api/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'hello' }),
      }),
    );
    expect(res.status).toBe(200);
    expect(getAssessor).toHaveBeenCalledWith('text');
    expect(analyzeSpy.mock.calls[0]![0].image).toBeUndefined();
    expect(analyzeSpy.mock.calls[0]![1].vision).toBeUndefined();
  });

  it.each([
    ['a GIF', new TextEncoder().encode('GIF89a-not-really-an-image')],
    ['a PDF with an image name', new TextEncoder().encode('%PDF-1.7 fake')],
    [
      'bytes that start like a PNG but do not decode',
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
    ],
  ])('415 with the image message for %s', async (_label, data) => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(
      upload((f) => f.set('image', imageFile(data, 'cat.png', 'image/png'))),
    );
    expect(res.status).toBe(415);
    const body = await res.json();
    expect(body.error).toEqual({
      code: 'unsupported_media_type',
      message: IMAGE_ERROR_MESSAGE.unsupported_media_type,
    });
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('415 for a decompression bomb (over 40 million pixels)', async () => {
    const bomb = new Uint8Array(
      await sharp({ create: { width: 6401, height: 6251, channels: 3, background: '#000' } })
        .png({ compressionLevel: 9 })
        .toBuffer(),
    );
    const { handle, analyzeSpy } = setup();
    const res = await handle(upload((f) => f.set('image', imageFile(bomb))));
    expect(res.status).toBe(415);
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('sends the AI an image with no EXIF or GPS (real sharp run)', async () => {
    const original = await jpegWithGps();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    const { handle, analyzeSpy } = setup();
    const res = await handle(
      upload((f) => f.set('image', imageFile(original, 'gps.jpg', 'image/jpeg'))),
    );
    expect(res.status).toBe(200);
    const sent = analyzeSpy.mock.calls[0]![0].image!.data;
    const meta = await sharp(sent).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
    expect(Buffer.from(sent).includes(Buffer.from('PhoneCo'))).toBe(false);
    expect([meta.width, meta.height]).toEqual([120, 80]);
  });
});

describe('size and shape limits (AC-3)', () => {
  it('413 with the image message for a file over 4 MB', async () => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(
      upload((f) => f.set('image', imageFile(new Uint8Array(MAX_IMAGE_BYTES + 1)))),
    );
    expect(res.status).toBe(413);
    expect((await res.json()).error.message).toBe(IMAGE_ERROR_MESSAGE.payload_too_large);
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('413 from Content-Length alone, before the body is read', async () => {
    const { handle, analyzeSpy } = setup();
    const req = upload((f) => f.set('image', imageFile(new Uint8Array(10))), {
      'content-length': String(5 * 1024 * 1024),
    });
    expect((await handle(req)).status).toBe(413);
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('400 invalid_input for two files, a non-file image, a missing image, and extra fields', async () => {
    const { handle, analyzeSpy } = setup();
    const data = await png();
    const cases: ((f: FormData) => void)[] = [
      (f) => {
        f.append('image', imageFile(data));
        f.append('image', imageFile(data));
      },
      (f) => f.set('image', 'not a file'),
      (f) => f.set('text', 'no image here'),
      (f) => {
        f.set('image', imageFile(data));
        f.set('SECRET-EXTRA', 'x');
      },
    ];
    for (const build of cases) {
      const res = await handle(upload(build));
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe('invalid_input');
      expect(JSON.stringify(body)).not.toContain('SECRET-EXTRA');
    }
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('400 invalid_region for an unknown region, before the image is decoded', async () => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(
      upload((f) => {
        f.set('image', imageFile(new TextEncoder().encode('GIF89a')));
        f.set('region', 'zz');
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_region');
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('a content type that is neither JSON nor multipart keeps the old 415', async () => {
    const { handle } = setup();
    const res = await handle(
      new Request('http://localhost/api/analyze', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: 'hi',
      }),
    );
    expect(res.status).toBe(415);
    expect((await res.json()).error.message).toBe(ERROR_MESSAGE.unsupported_media_type);
  });

  it('runs Arcjet first: a denied multipart request never reaches the body', async () => {
    const { handle, analyzeSpy } = setup({
      guard: { kind: 'deny', cause: 'rate', window: 'minute', retryAfterSeconds: 5 },
    });
    const res = await handle(upload((f) => f.set('image', imageFile(new Uint8Array(10)))));
    expect(res.status).toBe(429);
    expect(analyzeSpy).not.toHaveBeenCalled();
  });
});

describe('transcription outcomes (AC-8, AC-9)', () => {
  const withImage = async (extra: Record<string, string> = {}) =>
    upload((f) => {
      f.set('image', imageFile(PNG));
      for (const [k, v] of Object.entries(extra)) f.set(k, v);
    });

  it('422 image_unreadable when core says the text cannot be made out', async () => {
    const ai: AiAssessor = { assess: vi.fn() };
    const { handle } = setup({
      ai,
      analyze: async () => {
        throw new ImageUnreadableError();
      },
    });
    const res = await handle(await withImage());
    expect(res.status).toBe(422);
    expect((await res.json()).error).toEqual({
      code: 'image_unreadable',
      message: ERROR_MESSAGE.image_unreadable,
    });
    expect(ai.assess).not.toHaveBeenCalled();
  });

  it('503 ai_unavailable when an image only check cannot be transcribed', async () => {
    const { handle } = setup({
      analyze: async () => {
        throw new TranscriptionFailedError();
      },
    });
    const res = await handle(await withImage());
    expect(res.status).toBe(503);
    expect((await res.json()).error).toEqual({
      code: 'ai_unavailable',
      message: ERROR_MESSAGE.ai_unavailable,
    });
  });

  it('with pasted text, a failed transcription degrades to a 200 on the text and says so', async () => {
    const calls: unknown[] = [];
    const { handle, analyzeSpy } = setup({
      analyze: async (input, deps) => {
        calls.push({
          image: Boolean(input.image),
          ai: Boolean(deps.ai),
          vision: Boolean(deps.vision),
        });
        if (input.image) throw new TranscriptionFailedError();
        return coreAnalyze(input, deps);
      },
    });
    const res = await handle(
      await withImage({ text: 'Your account is blocked. Send your PIN to 0244000000 now.' }),
    );
    expect(res.status).toBe(200);
    const body = AssessmentSchema.parse(await res.json());
    expect(body.engine.degraded).toBe(true);
    expect(body.inputType).toBe('text');
    expect(body.unverified.join(' ')).toContain("couldn't read the screenshot");
    expect(analyzeSpy).toHaveBeenCalledTimes(2);
    // The retry is rules only: no image, no second AI call.
    expect(calls[1]).toEqual({ image: false, ai: false, vision: false });
  });

  it('a link alone counts as pasted input for the degrade path', async () => {
    const { handle } = setup({
      analyze: async (input, deps) => {
        if (input.image) throw new TranscriptionFailedError();
        return coreAnalyze(input, deps);
      },
    });
    const res = await handle(await withImage({ url: 'http://example.com/pay-now' }));
    expect(res.status).toBe(200);
  });

  it('any other error is a generic 500', async () => {
    const { handle } = setup({
      analyze: async () => {
        throw new Error('boom SECRET-PASTE-4412');
      },
    });
    const res = await handle(await withImage());
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('SECRET');
  });
});

describe('log line for image requests', () => {
  it('logs sizes and the outcome, never content, names or the transcript', async () => {
    const { handle, log } = setup();
    await handle(
      upload((f) => {
        f.set('image', imageFile(PNG, SECRET_NAME));
        f.set('text', SECRET_TEXT);
      }),
    );
    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0]![0] as Record<string, unknown>;
    expect(line).toMatchObject({
      route: 'analyze',
      status: 200,
      imageWidth: 60,
      imageHeight: 40,
      imageOutcome: 'read',
    });
    expect(typeof line.imageBytes).toBe('number');
    const text = JSON.stringify(line);
    expect(text).not.toContain('SECRET');
    expect(text).not.toContain(SECRET_NAME);
  });

  it('logs the failure outcomes', async () => {
    const unreadable = setup({
      analyze: async () => {
        throw new ImageUnreadableError();
      },
    });
    await unreadable.handle(upload((f) => f.set('image', imageFile(PNG))));
    expect(unreadable.log.mock.calls[0]![0]).toMatchObject({
      status: 422,
      imageOutcome: 'unreadable',
    });

    const gif = setup();
    await gif.handle(upload((f) => f.set('image', imageFile(new TextEncoder().encode('GIF89a')))));
    expect(gif.log.mock.calls[0]![0]).toMatchObject({ status: 415, imageOutcome: 'bad_type' });
  });
});
