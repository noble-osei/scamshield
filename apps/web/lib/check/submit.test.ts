import { describe, expect, it, vi } from 'vitest';
import { COPY } from './copy';
import { OTP_CONTENT, highAssessment } from './test-fixtures';
import { buildFormData, buildRequestBody, parseRetryAfter, submitCheck } from './submit';

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });

describe('buildRequestBody (AC-2)', () => {
  it('sends a lone link as url only, with region and category', () => {
    expect(buildRequestBody('https://paypa1-secure.com/login', 'gh', 'link')).toEqual({
      url: 'https://paypa1-secure.com/login',
      region: 'gh',
      category: 'link',
    });
  });
  it('sends anything else as text only, with no category when none is chosen', () => {
    expect(buildRequestBody(OTP_CONTENT, 'global')).toEqual({
      text: OTP_CONTENT,
      region: 'global',
    });
  });
});

describe('submitCheck', () => {
  it('returns the assessment and the exact content sent', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(highAssessment()));
    const r = await submitCheck(`  ${OTP_CONTENT}  `, 'gh', undefined, fetchImpl);
    expect(r).toMatchObject({ ok: true, content: OTP_CONTENT });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('/api/analyze');
    expect(JSON.parse(init.body)).toEqual({ text: OTP_CONTENT, region: 'gh' });
  });

  it('shows a 400 message and keeps going without a cooldown (AC-6)', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        json(
          { error: { code: 'invalid_input', message: 'That input is too long.' } },
          { status: 400 },
        ),
      );
    expect(await submitCheck('x', 'global', undefined, fetchImpl)).toEqual({
      ok: false,
      kind: 'http',
      status: 400,
      message: 'That input is too long.',
    });
  });

  it('reads Retry-After on a 429 (AC-6)', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        json(
          { error: { code: 'rate_limited', message: 'Slow down a little.' } },
          { status: 429, headers: { 'retry-after': '30' } },
        ),
      );
    expect(await submitCheck('x', 'global', undefined, fetchImpl)).toMatchObject({
      ok: false,
      status: 429,
      retryAfterSeconds: 30,
    });
  });

  it('reports a network failure with the connection copy (AC-6)', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await submitCheck('x', 'global', undefined, fetchImpl)).toEqual({
      ok: false,
      kind: 'network',
      message: COPY.networkError,
    });
  });

  it('uses a generic message when an error body is not the standard shape', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('nope', { status: 502 }));
    expect(await submitCheck('x', 'global', undefined, fetchImpl)).toMatchObject({
      ok: false,
      message: COPY.genericError,
    });
  });

  it('refuses a 200 that is not a valid assessment', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ risk: 'safe', summary: 'x' }));
    expect(await submitCheck('x', 'global', undefined, fetchImpl)).toMatchObject({
      ok: false,
      message: COPY.unreadableResult,
    });
  });
});

describe('parseRetryAfter', () => {
  it('rounds up seconds and falls back when missing or invalid', () => {
    expect(parseRetryAfter('30')).toBe(30);
    expect(parseRetryAfter('1.2')).toBe(2);
    expect(parseRetryAfter(null)).toBe(60);
    expect(parseRetryAfter('soon')).toBe(60);
  });
});

describe('multipart submit with a screenshot (AC-6)', () => {
  const image = new Blob([new Uint8Array(10)], { type: 'image/webp' });

  it('builds FormData with image, text, category and region', () => {
    const { form, text } = buildFormData(`  ${OTP_CONTENT} `, 'gh', 'message', image);
    expect(text).toBe(OTP_CONTENT);
    expect(form.get('text')).toBe(OTP_CONTENT);
    expect(form.get('category')).toBe('message');
    expect(form.get('region')).toBe('gh');
    const file = form.get('image') as File;
    expect(file.name).toBe('screenshot.webp');
    expect(file.type).toBe('image/webp');
  });

  it('leaves text and category out when empty, and names a JPEG .jpg', () => {
    const jpeg = new Blob([new Uint8Array(3)], { type: 'image/jpeg' });
    const { form } = buildFormData('   ', 'global', undefined, jpeg);
    expect(form.has('text')).toBe(false);
    expect(form.has('category')).toBe(false);
    expect((form.get('image') as File).name).toBe('screenshot.jpg');
  });

  it('posts FormData without a content-type header and returns the text sent', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(highAssessment()));
    const r = await submitCheck('', 'gh', undefined, fetchImpl, undefined, image);
    expect(r).toMatchObject({ ok: true, content: '' });
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.headers).toBeUndefined();
  });

  it.each([
    [422, 'image_unreadable', "We couldn't read that image."],
    [503, 'ai_unavailable', 'Image checks are unavailable right now.'],
  ])("shows the API's message on %i", async (status, code, message) => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ error: { code, message } }, { status }));
    const r = await submitCheck('', 'gh', undefined, fetchImpl, undefined, image);
    expect(r).toEqual({ ok: false, kind: 'http', status, message });
  });
});
