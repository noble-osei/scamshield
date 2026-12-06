import { describe, expect, it, vi } from 'vitest';
import { dataUrlToBlob, recheck } from './recheck';
import { OTP_CONTENT, highAssessment } from './test-fixtures';

const ok = () =>
  new Response(JSON.stringify(highAssessment()), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

describe('dataUrlToBlob', () => {
  it('decodes a webp data URL', async () => {
    const b = dataUrlToBlob('data:image/webp;base64,AAEC')!;
    expect(b.type).toBe('image/webp');
    expect(Array.from(new Uint8Array(await b.arrayBuffer()))).toEqual([0, 1, 2]);
  });
  it('refuses anything else', () => {
    expect(dataUrlToBlob('data:image/svg+xml;base64,AAAA')).toBeNull();
    expect(dataUrlToBlob('https://x.test/a.png')).toBeNull();
  });
});

describe('recheck (web/0004 AC-9)', () => {
  const stored = (over = {}) => ({
    content: OTP_CONTENT,
    assessment: highAssessment({ region: 'gh', category: 'message' }),
    createdAt: '2026-12-06T12:00:00.000Z',
    ...over,
  });

  it('resubmits the stored text with the same region and category', async () => {
    const f = vi.fn().mockResolvedValue(ok());
    const r = await recheck(stored(), undefined, f);
    expect(r.ok).toBe(true);
    const [, init] = f.mock.calls[0]!;
    expect(JSON.parse(init.body)).toEqual({ text: OTP_CONTENT, region: 'gh', category: 'message' });
  });

  it('resubmits the stored screenshot as multipart', async () => {
    const f = vi.fn().mockResolvedValue(ok());
    await recheck(
      stored({
        content: '',
        image: { dataUrl: 'data:image/webp;base64,AAEC', width: 1, height: 1 },
      }),
      undefined,
      f,
    );
    const [, init] = f.mock.calls[0]!;
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get('image')).toBeInstanceOf(Blob);
    expect((init.body as FormData).get('region')).toBe('gh');
    expect((init.body as FormData).has('text')).toBe(false);
  });
});
