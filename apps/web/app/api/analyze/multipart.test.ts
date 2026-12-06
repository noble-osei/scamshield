import { describe, expect, it } from 'vitest';
import { readMultipart } from './multipart';
import { MAX_IMAGE_BYTES, MAX_MULTIPART_BYTES } from './schema';

const bytes = (n: number) => new Uint8Array(n).fill(7);

function upload(build: (f: FormData) => void, headers: Record<string, string> = {}) {
  const form = new FormData();
  build(form);
  return new Request('http://localhost/api/analyze', { method: 'POST', body: form, headers });
}

const file = (n = 10, name = 'shot.png') => new File([bytes(n)], name, { type: 'image/png' });

describe('readMultipart (AC-1, AC-3)', () => {
  it('accepts one image plus the optional text fields', async () => {
    const res = await readMultipart(
      upload((f) => {
        f.set('image', file(10));
        f.set('text', 'hello');
        f.set('region', 'gh');
        f.set('category', 'job');
      }),
    );
    if (!res.ok) throw new Error('expected ok');
    expect(res.fields).toEqual({ text: 'hello', region: 'gh', category: 'job' });
    expect(res.image).toEqual(bytes(10));
  });

  it('an image alone is enough', async () => {
    const res = await readMultipart(upload((f) => f.set('image', file())));
    expect(res.ok).toBe(true);
  });

  it('a file over 4 MB is payload_too_large, at the limit it is fine', async () => {
    const over = await readMultipart(upload((f) => f.set('image', file(MAX_IMAGE_BYTES + 1))));
    expect(over).toEqual({ ok: false, code: 'payload_too_large' });
    const at = await readMultipart(upload((f) => f.set('image', file(MAX_IMAGE_BYTES))));
    expect(at.ok).toBe(true);
  });

  it('a body over 4.2 MB is refused from Content-Length without reading it', async () => {
    let pulled = false;
    const body = new ReadableStream<Uint8Array>(
      {
        pull() {
          pulled = true;
        },
      },
      { highWaterMark: 0 },
    );
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: {
        'content-type': 'multipart/form-data; boundary=x',
        'content-length': String(MAX_MULTIPART_BYTES + 1),
      },
      body,
      // @ts-expect-error `duplex` is required by Node for streamed bodies and missing from the DOM types.
      duplex: 'half',
    });
    expect(await readMultipart(req)).toEqual({ ok: false, code: 'payload_too_large' });
    expect(pulled).toBe(false);
  });

  it('with no Content-Length the stream is cut at the cap', async () => {
    const chunk = bytes(512 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
        if (sent > 10 * 1024 * 1024) controller.close();
      },
    });
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=x' },
      body,
      // @ts-expect-error see above
      duplex: 'half',
    });
    expect(await readMultipart(req)).toEqual({ ok: false, code: 'payload_too_large' });
    expect(sent).toBeLessThan(MAX_MULTIPART_BYTES + 2 * chunk.byteLength);
  });

  it('two files, or a second file under another name, is invalid_input', async () => {
    const two = await readMultipart(
      upload((f) => {
        f.append('image', file());
        f.append('image', file());
      }),
    );
    expect(two).toMatchObject({ ok: false, code: 'invalid_input' });
    const other = await readMultipart(
      upload((f) => {
        f.set('image', file());
        f.set('extra', file(5, 'secret-name.png'));
      }),
    );
    expect(other).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(JSON.stringify(other)).not.toContain('secret-name');
  });

  it('an image field that is not a file is invalid_input', async () => {
    const res = await readMultipart(upload((f) => f.set('image', 'not a file')));
    expect(res).toMatchObject({ ok: false, code: 'invalid_input' });
  });

  it('a missing image is invalid_input', async () => {
    const res = await readMultipart(upload((f) => f.set('text', 'hello')));
    expect(res).toMatchObject({
      ok: false,
      code: 'invalid_input',
      issues: [{ path: 'image' }],
    });
  });

  it('unknown or repeated text fields, and long text, are invalid_input without echoing them', async () => {
    const unknown = await readMultipart(
      upload((f) => {
        f.set('image', file());
        f.set('SECRET-FIELD', 'x');
      }),
    );
    expect(unknown).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(JSON.stringify(unknown)).not.toContain('SECRET-FIELD');
    const twice = await readMultipart(
      upload((f) => {
        f.set('image', file());
        f.append('text', 'a');
        f.append('text', 'b');
      }),
    );
    expect(twice).toMatchObject({ ok: false, code: 'invalid_input' });
    const long = await readMultipart(
      upload((f) => {
        f.set('image', file());
        f.set('text', 'x'.repeat(10_001));
      }),
    );
    expect(long).toMatchObject({ ok: false, code: 'invalid_input' });
  });

  it('a broken multipart body is invalid_input, not a crash', async () => {
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=nope' },
      body: 'garbage',
    });
    expect(await readMultipart(req)).toMatchObject({ ok: false, code: 'invalid_input' });
  });
});
