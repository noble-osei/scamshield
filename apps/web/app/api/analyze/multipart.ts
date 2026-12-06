import { MAX_IMAGE_BYTES, MAX_MULTIPART_BYTES, MultipartFieldsSchema } from './schema';
import type { AnalyzeRequest } from './schema';

export type MultipartResult =
  | { ok: true; fields: AnalyzeRequest; image: Uint8Array<ArrayBuffer> }
  | { ok: false; code: 'payload_too_large' }
  | { ok: false; code: 'invalid_input'; issues: { path: string; message: string }[] };

/**
 * Reads the body but gives up as soon as it passes the cap, so a huge upload is never buffered.
 * The declared length is checked first, and the stream cap covers a missing or untrue one.
 */
async function readCapped(
  request: Request,
  cap: number,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > cap) return undefined;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return bytes;
}

const invalid = (path: string, message: string): MultipartResult => ({
  ok: false,
  code: 'invalid_input',
  issues: [{ path, message }],
});

/**
 * Spec _root/0002 AC-1 and AC-3: one `image` file plus optional text fields, under the byte caps.
 * The body is capped before `formData()` parses it. Field names and file names never reach a
 * message or a log (only fixed text and the field path).
 */
export async function readMultipart(request: Request): Promise<MultipartResult> {
  const bytes = await readCapped(request, MAX_MULTIPART_BYTES);
  if (!bytes) return { ok: false, code: 'payload_too_large' };

  let form: FormData;
  try {
    const contentType = request.headers.get('content-type') ?? '';
    form = await new Response(bytes, { headers: { 'content-type': contentType } }).formData();
  } catch {
    return invalid('', 'Could not read the upload.');
  }

  const text: Record<string, string> = {};
  let image: File | undefined;
  for (const [name, value] of form.entries()) {
    if (value instanceof File) {
      if (name !== 'image') return invalid('', 'Unknown field.');
      if (image) return invalid('image', 'Send one image.');
      image = value;
      continue;
    }
    if (name === 'image') return invalid('image', 'The image must be a file.');
    if (name in text) return invalid(name, 'Send each field once.');
    text[name] = value;
  }
  if (!image) return invalid('image', 'Add an image.');
  if (image.size > MAX_IMAGE_BYTES) return { ok: false, code: 'payload_too_large' };

  const parsed = MultipartFieldsSchema.safeParse(text);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'invalid_input',
      issues: parsed.error.issues.map((i) => ({
        path: i.path.map(String).join('.'),
        message: i.code === 'unrecognized_keys' ? 'Unknown field.' : i.message,
      })),
    };
  }
  return { ok: true, fields: parsed.data, image: new Uint8Array(await image.arrayBuffer()) };
}
