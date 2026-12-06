import { analyze as coreAnalyze, type AiAssessor } from '@scamshield/core';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { catalog, regions } from '../../../lib/engine/catalog';
import type { Guard } from './guard';
import { createAnalyzeHandler } from './handler';
import { ERROR_MESSAGE, GUIDED_ALONE_MESSAGE } from './schema';

const SECRET_ORG = 'SECRET-ORG-Ghstore-7731';
const SECRET_PAY = 'SECRET-PAY-GHS-350';
const PNG = new Uint8Array(
  await sharp({ create: { width: 60, height: 40, channels: 3, background: '#336699' } })
    .png()
    .toBuffer(),
);

function setup() {
  const log = vi.fn();
  // Core does not know `guided` until PJA-T01 merges, so it is removed before core runs. The spy
  // still records exactly what the route handed over.
  const analyzeSpy = vi.fn<typeof coreAnalyze>(async (input, deps) => {
    const rest: Record<string, unknown> & typeof input = { ...input };
    delete rest['guided'];
    // Stands in for the transcript when only an image came in.
    return coreAnalyze({ ...rest, text: rest.text ?? TEXT, image: undefined }, deps);
  });
  const handle = createAnalyzeHandler({
    guard: vi.fn<Guard>(async () => ({ kind: 'allow' })),
    getAssessor: () => undefined as AiAssessor | undefined,
    getTranscriber: () => ({ transcribe: vi.fn() }),
    catalog,
    regions,
    log,
    analyze: analyzeSpy,
  });
  return { handle, log, analyzeSpy };
}

const json = (body: unknown) =>
  new Request('http://localhost/api/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

function multipart(fields: Record<string, string>, withImage = true) {
  const form = new FormData();
  if (withImage) form.set('image', new File([PNG], 'shot.png', { type: 'image/png' }));
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return new Request('http://localhost/api/analyze', { method: 'POST', body: form });
}

const TEXT = 'Pay a small fee to start work at the Armed Forces recruitment';
const JOB = { kind: 'job', askedToPay: 'yes', payAmount: SECRET_PAY, organisation: SECRET_ORG };
const INVESTMENT = { kind: 'investment', promisedReturn: '40% monthly', organisation: 'Ghstore' };

async function expectInvalid(res: Response, message = ERROR_MESSAGE.invalid_input) {
  expect(res.status).toBe(400);
  const body = (await res.json()) as { error: { code: string; message: string } };
  expect(body.error.code).toBe('invalid_input');
  expect(body.error.message).toBe(message);
  return body;
}

describe('guided input, JSON (spec _root/0003 AC-1, AC-2)', () => {
  it.each([
    ['job', JOB],
    ['investment', INVESTMENT],
  ] as const)('accepts guided %s answers and hands them to analyze', async (category, guided) => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(json({ text: TEXT, category, guided }));
    expect(res.status).toBe(200);
    expect(analyzeSpy.mock.calls[0]![0]).toMatchObject({ category, guided });
  });

  it('accepts guided answers with only a link', async () => {
    const { handle } = setup();
    const res = await handle(
      json({ url: 'https://example.com/apply', category: 'job', guided: { kind: 'job' } }),
    );
    expect(res.status).toBe(200);
  });

  it('every guided field is optional: {kind} alone passes', async () => {
    const { handle } = setup();
    expect(
      (await handle(json({ text: TEXT, category: 'job', guided: { kind: 'job' } }))).status,
    ).toBe(200);
  });

  it('drops an empty guided object before parsing, so it needs no category', async () => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(json({ text: TEXT, guided: {} }));
    expect(res.status).toBe(200);
    expect(analyzeSpy.mock.calls[0]![0]).not.toHaveProperty('guided');
  });

  it('an empty guided object alone is the usual "provide a message" error, not the guided one', async () => {
    const { handle } = setup();
    const body = await expectInvalid(await handle(json({ guided: {}, category: 'job' })));
    expect(JSON.stringify(body)).not.toContain(GUIDED_ALONE_MESSAGE);
  });

  it('requests without guided are unchanged', async () => {
    const { handle, analyzeSpy } = setup();
    expect((await handle(json({ text: TEXT, category: 'job' }))).status).toBe(200);
    expect(analyzeSpy.mock.calls[0]![0]).not.toHaveProperty('guided');
    await expectInvalid(await handle(json({ category: 'job' })));
  });

  it.each([
    ['category message', { text: TEXT, category: 'message', guided: JOB }],
    ['no category', { text: TEXT, guided: JOB }],
    ['kind differs from category', { text: TEXT, category: 'investment', guided: JOB }],
    ['kind other', { text: TEXT, category: 'job', guided: { kind: 'other' } }],
    ['no kind', { text: TEXT, category: 'job', guided: { askedToPay: 'yes' } }],
    ['unknown field', { text: TEXT, category: 'job', guided: { ...JOB, extra: 'x' } }],
    [
      'job field on investment',
      { text: TEXT, category: 'investment', guided: { kind: 'investment', askedToPay: 'yes' } },
    ],
    ['wrong type', { text: TEXT, category: 'job', guided: { kind: 'job', askedToPay: true } }],
    [
      'bad enum',
      { text: TEXT, category: 'job', guided: { kind: 'job', contactChannel: 'pigeon' } },
    ],
    ['guided not an object', { text: TEXT, category: 'job', guided: 'job' }],
    ['guided null', { text: TEXT, category: 'job', guided: null }],
    ['guided an array', { text: TEXT, category: 'job', guided: [] }],
    [
      'organisation too long',
      { text: TEXT, category: 'job', guided: { kind: 'job', organisation: 'x'.repeat(101) } },
    ],
    [
      'promise too long',
      { text: TEXT, category: 'job', guided: { kind: 'job', promise: 'x'.repeat(201) } },
    ],
    [
      'payAmount too long',
      { text: TEXT, category: 'job', guided: { kind: 'job', payAmount: 'x'.repeat(41) } },
    ],
    [
      'promisedReturn too long',
      {
        text: TEXT,
        category: 'investment',
        guided: { kind: 'investment', promisedReturn: 'x'.repeat(101) },
      },
    ],
  ])('400 invalid_input for %s', async (_label, body) => {
    const { handle, analyzeSpy } = setup();
    await expectInvalid(await handle(json(body)));
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('accepts answers exactly at the length caps', async () => {
    const { handle } = setup();
    const res = await handle(
      json({
        text: TEXT,
        category: 'job',
        guided: {
          kind: 'job',
          organisation: 'x'.repeat(100),
          promise: 'x'.repeat(200),
          payAmount: 'x'.repeat(40),
        },
      }),
    );
    expect(res.status).toBe(200);
  });

  it.each([
    ['no text or link', { category: 'job', guided: JOB }],
    ['blank text', { text: '   ', category: 'job', guided: JOB }],
  ])('guided answers alone (%s) get the guided message', async (_label, body) => {
    const { handle } = setup();
    await expectInvalid(await handle(json(body)), GUIDED_ALONE_MESSAGE);
  });

  it('error bodies never echo guided values', async () => {
    const { handle } = setup();
    const res = await handle(
      json({
        text: TEXT,
        category: 'job',
        guided: { ...JOB, askedToPay: SECRET_PAY, extra: SECRET_ORG },
      }),
    );
    expect(res.status).toBe(400);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain('SECRET');
  });
});

describe('guided input, multipart (AC-1, AC-2)', () => {
  it('accepts guided as one JSON string field, with an image alone', async () => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(
      multipart({ category: 'investment', guided: JSON.stringify(INVESTMENT) }),
    );
    expect(res.status).toBe(200);
    expect(analyzeSpy.mock.calls[0]![0]).toMatchObject({
      category: 'investment',
      guided: INVESTMENT,
    });
  });

  it('drops an empty guided object, as a JSON string', async () => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(multipart({ guided: '{}', text: TEXT }));
    expect(res.status).toBe(200);
    expect(analyzeSpy.mock.calls[0]![0]).not.toHaveProperty('guided');
  });

  it('requests without guided are unchanged', async () => {
    const { handle } = setup();
    expect((await handle(multipart({ text: TEXT }))).status).toBe(200);
  });

  it.each([
    ['not JSON', { category: 'job', guided: `{not json ${SECRET_ORG}` }],
    ['empty string', { category: 'job', guided: '' }],
    ['a JSON string', { category: 'job', guided: '"job"' }],
    ['a JSON array', { category: 'job', guided: '[]' }],
    ['null', { category: 'job', guided: 'null' }],
    ['category message', { category: 'message', guided: JSON.stringify(JOB) }],
    ['no category', { guided: JSON.stringify(JOB) }],
    ['kind differs from category', { category: 'investment', guided: JSON.stringify(JOB) }],
    ['unknown field', { category: 'job', guided: JSON.stringify({ ...JOB, extra: 1 }) }],
    ['wrong type', { category: 'job', guided: JSON.stringify({ kind: 'job', askedToPay: 1 }) }],
    [
      'too long',
      { category: 'job', guided: JSON.stringify({ kind: 'job', organisation: 'x'.repeat(101) }) },
    ],
  ])('400 invalid_input for guided %s', async (_label, fields) => {
    const { handle, analyzeSpy } = setup();
    const body = await expectInvalid(await handle(multipart(fields)));
    expect(JSON.stringify(body)).not.toContain('SECRET');
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('a second guided field is refused', async () => {
    const { handle } = setup();
    const form = new FormData();
    form.set('image', new File([PNG], 'shot.png', { type: 'image/png' }));
    form.append('guided', '{}');
    form.append('guided', '{}');
    await expectInvalid(
      await handle(new Request('http://localhost/api/analyze', { method: 'POST', body: form })),
    );
  });
});

describe('logs carry no guided values', () => {
  it.each([
    ['JSON', () => json({ text: TEXT, category: 'job', guided: JOB })],
    ['multipart', () => multipart({ category: 'job', guided: JSON.stringify(JOB), text: TEXT })],
    ['rejected JSON', () => json({ text: TEXT, category: 'job', guided: { ...JOB, extra: 1 } })],
    ['rejected multipart', () => multipart({ category: 'job', guided: `{bad ${SECRET_ORG}` })],
  ])('%s', async (_label, build) => {
    const { handle, log } = setup();
    await handle(build());
    expect(log).toHaveBeenCalledTimes(1);
    const line = JSON.stringify(log.mock.calls[0]![0]);
    expect(line).not.toContain('SECRET');
    expect(line).not.toContain('Ghstore');
    expect(line).not.toContain('guided');
    expect(line).not.toContain('askedToPay');
  });
});
