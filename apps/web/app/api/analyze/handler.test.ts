import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AiAssessError,
  analyze as coreAnalyze,
  AssessmentSchema,
  createAiAssessor,
  type AiAssessor,
  type AiRequest,
} from '@scamshield/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AI_TIMEOUT_MS } from '../../../lib/engine/assessor';
import { catalog, regions } from '../../../lib/engine/catalog';
import type { Guard, GuardOutcome } from './guard';
import { createAnalyzeHandler, type AnalyzeHandlerDeps } from './handler';
import { ERROR_MESSAGE, MAX_BODY_BYTES, RATE_LIMIT_MESSAGE } from './schema';

const demo = readFileSync(
  fileURLToPath(new URL('../../../../../data/eval/demo/demo.jsonl', import.meta.url)),
  'utf8',
)
  .trim()
  .split('\n')
  .map(
    (l) =>
      JSON.parse(l) as {
        id: string;
        category: string;
        region: string;
        expected: string;
        text: string;
      },
  );

const SECRET_TEXT = 'SECRET-PAYLOAD-7731 send the code to https://evil.example/secret-path';
const EMPTY_REVIEW = { hitReviews: [], extraFlags: [], claims: [], summary: 'Looks risky.' };

function post(
  body: unknown,
  headers: Record<string, string> = { 'content-type': 'application/json' },
) {
  return new Request('http://localhost/api/analyze', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

interface SetupOptions {
  /** What the stubbed Arcjet guard decides. Defaults to allow. */
  guard?: GuardOutcome;
  ai?: AiAssessor;
  urlIntel?: AnalyzeHandlerDeps['urlIntel'];
  analyze?: AnalyzeHandlerDeps['analyze'];
  now?: () => number;
}

function setup(opts: SetupOptions = {}) {
  const log = vi.fn();
  const guard = vi.fn<Guard>(async () => opts.guard ?? { kind: 'allow' });
  const analyzeSpy = vi.fn<typeof coreAnalyze>(opts.analyze ?? coreAnalyze);
  const handle = createAnalyzeHandler({
    guard,
    getAssessor: () => opts.ai,
    urlIntel: opts.urlIntel,
    catalog,
    regions,
    log,
    analyze: analyzeSpy,
    ...(opts.now ? { now: opts.now } : {}),
  });
  return { handle, log, guard, analyzeSpy };
}

afterEach(() => vi.useRealTimers());

describe('happy path (AC-1, AC-2)', () => {
  it('returns a valid Assessment with no-store for a scam sample', async () => {
    const ai: AiAssessor = { assess: vi.fn().mockResolvedValue(EMPTY_REVIEW) };
    const { handle } = setup({ ai });
    const sample = demo[0]!;
    const res = await handle(post({ text: sample.text, category: sample.category }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = AssessmentSchema.parse(await res.json());
    expect(body.risk).toBe(sample.expected);
    expect(body.region).toBe('global');
    expect(ai.assess).toHaveBeenCalledTimes(1);
  });

  it('accepts a url only body', async () => {
    const { handle } = setup();
    const res = await handle(post({ url: 'http://example.com/pay-now' }));
    expect(res.status).toBe(200);
    expect(AssessmentSchema.parse(await res.json()).inputType).toBe('url');
  });

  it('uses the gh region pack and reports it', async () => {
    const { handle } = setup();
    const res = await handle(post({ text: demo[1]!.text, region: 'gh' }));
    expect(res.status).toBe(200);
    expect(AssessmentSchema.parse(await res.json()).region).toBe('gh');
  });

  it('defaults region to global', async () => {
    const { handle } = setup();
    const body = AssessmentSchema.parse(await (await handle(post({ text: demo[0]!.text }))).json());
    expect(body.region).toBe('global');
  });

  it.each(demo.filter((d) => d.id !== 'demo-4'))(
    'rules only gives $id its expected level',
    async (d) => {
      const { handle } = setup();
      const body = AssessmentSchema.parse(
        await (await handle(post({ text: d.text, region: d.region }))).json(),
      );
      expect(body.risk).toBe(d.expected);
    },
  );
});

describe('invalid region (AC-2)', () => {
  it('returns 400 invalid_region for an unknown pack', async () => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(post({ text: 'hello', region: 'zz' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual({
      code: 'invalid_region',
      message: ERROR_MESSAGE.invalid_region,
    });
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('does not treat object prototype names as regions', async () => {
    const { handle } = setup();
    expect((await handle(post({ text: 'hello', region: '__proto__' }))).status).toBe(400);
    expect((await handle(post({ text: 'hello', region: 'constructor' }))).status).toBe(400);
  });
});

describe('input errors (AC-3, AC-9)', () => {
  async function error(res: Response) {
    return (await res.json()).error as { code: string; message: string; issues?: unknown };
  }

  it('400 invalid_json for unparsable JSON', async () => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(post('{not json ' + SECRET_TEXT));
    expect(res.status).toBe(400);
    expect(await error(res)).toEqual({ code: 'invalid_json', message: ERROR_MESSAGE.invalid_json });
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['no text or url', {}],
    ['blank text', { text: '   ' }],
    ['text over 10,000 chars', { text: 'a'.repeat(10_001) }],
    ['url over 2,048 chars', { url: 'http://a.example/' + 'a'.repeat(2048) }],
    ['unknown field', { text: 'hi', guided: true }],
    ['bad category', { text: 'hi', category: 'nope' }],
    ['array body', [SECRET_TEXT]],
    ['null body', null],
    ['text is a number', { text: 5 }],
  ])('400 invalid_input for %s', async (_label, body) => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(post(body));
    expect(res.status).toBe(400);
    const err = await error(res);
    expect(err.code).toBe('invalid_input');
    expect(err.message).toBe(ERROR_MESSAGE.invalid_input);
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('accepts text of exactly 10,000 chars', async () => {
    const { handle } = setup();
    expect((await handle(post({ text: 'a'.repeat(10_000) }))).status).toBe(200);
  });

  it('413 payload_too_large for a body over 64 KB (streamed, no content-length)', async () => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(post({ text: 'a'.repeat(MAX_BODY_BYTES) }));
    expect(res.status).toBe(413);
    expect(await error(res)).toEqual({
      code: 'payload_too_large',
      message: ERROR_MESSAGE.payload_too_large,
    });
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('413 when content-length already declares too much', async () => {
    const { handle } = setup();
    const res = await handle(
      post(
        { text: 'hi' },
        { 'content-type': 'application/json', 'content-length': String(MAX_BODY_BYTES + 1) },
      ),
    );
    expect(res.status).toBe(413);
  });

  it.each([
    ['text/plain'],
    ['application/x-www-form-urlencoded'],
    ['multipart/form-data; boundary=x'],
    [''],
  ])('415 unsupported_media_type for content type "%s"', async (ct) => {
    const { handle, analyzeSpy } = setup();
    const res = await handle(post({ text: 'hi' }, ct ? { 'content-type': ct } : {}));
    expect(res.status).toBe(415);
    expect(await error(res)).toEqual({
      code: 'unsupported_media_type',
      message: ERROR_MESSAGE.unsupported_media_type,
    });
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('accepts application/json with a charset', async () => {
    const { handle } = setup();
    const res = await handle(
      post({ text: 'hi' }, { 'content-type': 'Application/JSON; charset=utf-8' }),
    );
    expect(res.status).toBe(200);
  });

  it('no error body echoes the submitted content, including unknown field names', async () => {
    const { handle } = setup();
    const bodies = [
      { [SECRET_TEXT]: 1, text: 'hi' },
      { text: SECRET_TEXT, category: SECRET_TEXT },
      { text: SECRET_TEXT, region: SECRET_TEXT },
      { url: SECRET_TEXT + 'a'.repeat(3000) },
    ];
    for (const b of bodies) {
      const res = await handle(post(b));
      expect(res.status).toBe(400);
      expect(JSON.stringify(await res.json())).not.toContain('SECRET-PAYLOAD');
    }
  });

  it('500 internal with a generic body when analyze throws', async () => {
    const { handle, log } = setup({
      analyze: async () => {
        throw new TypeError(`leak ${SECRET_TEXT}`);
      },
    });
    const res = await handle(post({ text: SECRET_TEXT }));
    expect(res.status).toBe(500);
    const text = JSON.stringify(await res.json());
    expect(text).toContain('internal');
    expect(text).not.toContain('SECRET-PAYLOAD');
    expect(text).not.toContain('TypeError');
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET-PAYLOAD');
    expect(log.mock.calls[0]![0]).toMatchObject({ status: 500, errorName: 'TypeError' });
  });
});

describe('Arcjet (AC-4, AC-5, AC-10)', () => {
  it('429 rate_limited with Retry-After for the minute limit, analyze not called', async () => {
    const ai: AiAssessor = { assess: vi.fn() };
    const { handle, analyzeSpy } = setup({
      ai,
      guard: { kind: 'deny', cause: 'rate', window: 'minute', retryAfterSeconds: 42 },
    });
    const res = await handle(post({ text: 'hi' }));
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('42');
    expect((await res.json()).error).toEqual({
      code: 'rate_limited',
      message: RATE_LIMIT_MESSAGE.minute,
    });
    expect(analyzeSpy).not.toHaveBeenCalled();
    expect(ai.assess).not.toHaveBeenCalled();
  });

  it('429 with the day message for the daily limit', async () => {
    const { handle } = setup({
      guard: { kind: 'deny', cause: 'rate', window: 'day', retryAfterSeconds: 3600 },
    });
    const res = await handle(post({ text: 'hi' }));
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('3600');
    expect((await res.json()).error.message).toBe(RATE_LIMIT_MESSAGE.day);
  });

  it.each(['bot', 'shield'] as const)(
    '403 forbidden for a %s deny, analyze not called',
    async (cause) => {
      const { handle, analyzeSpy } = setup({ guard: { kind: 'deny', cause } });
      const res = await handle(post({ text: 'hi' }));
      expect(res.status).toBe(403);
      expect((await res.json()).error).toEqual({
        code: 'forbidden',
        message: ERROR_MESSAGE.forbidden,
      });
      expect(analyzeSpy).not.toHaveBeenCalled();
    },
  );

  it('503 unavailable with no key, before any body checks, analyze not called', async () => {
    const { handle, analyzeSpy } = setup({ guard: { kind: 'unconfigured' } });
    const res = await handle(post('not json', { 'content-type': 'text/plain' }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toEqual({
      code: 'unavailable',
      message: ERROR_MESSAGE.unavailable,
    });
    expect(analyzeSpy).not.toHaveBeenCalled();
  });

  it('fails open on a transient Arcjet error, and logs it', async () => {
    const { handle, log } = setup({ guard: { kind: 'error' } });
    const res = await handle(post({ text: 'hi' }));
    expect(res.status).toBe(200);
    expect(log.mock.calls[0]![0]).toMatchObject({ arcjet: 'error', arcjetError: 'transient' });
  });

  it('fails closed with 503 on any other Arcjet setup error, analyze not called', async () => {
    const { handle, log, analyzeSpy } = setup({ guard: { kind: 'config' } });
    const res = await handle(post({ text: 'hi' }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toEqual({
      code: 'unavailable',
      message: ERROR_MESSAGE.unavailable,
    });
    expect(analyzeSpy).not.toHaveBeenCalled();
    expect(log.mock.calls[0]![0]).toMatchObject({
      status: 503,
      arcjet: 'error',
      arcjetError: 'config',
    });
  });

  it('fails closed with 503 when Arcjet rejects the key, analyze not called', async () => {
    const { handle, log, analyzeSpy } = setup({ guard: { kind: 'key_rejected' } });
    const res = await handle(post({ text: 'hi' }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toEqual({
      code: 'unavailable',
      message: ERROR_MESSAGE.unavailable,
    });
    expect(analyzeSpy).not.toHaveBeenCalled();
    expect(log.mock.calls[0]![0]).toMatchObject({
      status: 503,
      arcjet: 'error',
      arcjetError: 'key_rejected',
    });
  });

  it('runs the guard before anything else, once', async () => {
    const { handle, guard } = setup();
    await handle(post('x', { 'content-type': 'text/plain' }));
    expect(guard).toHaveBeenCalledTimes(1);
  });
});

describe('degraded path (AC-6, AC-7)', () => {
  async function degraded(res: Response) {
    expect(res.status).toBe(200);
    const body = AssessmentSchema.parse(await res.json());
    expect(body.engine.degraded).toBe(true);
    expect(body.confidence).toBe('low');
    expect(body.unverified.join(' ')).toContain('AI review was not available');
    return body;
  }

  it.each([
    ['429 quota', new AiAssessError({ code: 'provider', message: 'HTTP 429' })],
    ['503 overloaded', new AiAssessError({ code: 'provider', message: 'HTTP 503' })],
    ['schema failure', new AiAssessError({ code: 'schema', message: 'bad output' })],
    ['plain error', new Error('network down')],
  ])('AI %s gives a degraded 200 with exactly one AI call', async (_label, err) => {
    const ai: AiAssessor = { assess: vi.fn().mockRejectedValue(err) };
    const { handle, log } = setup({ ai });
    await degraded(await handle(post({ text: demo[0]!.text })));
    expect(ai.assess).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toMatchObject({
      status: 200,
      degraded: true,
      aiFailure: err instanceof AiAssessError ? err.code : 'provider',
    });
  });

  it('AI timeout gives a degraded 200 at the 6 s cap, one call', async () => {
    vi.useFakeTimers();
    const generate = vi.fn(() => new Promise<never>(() => {}));
    const ai = createAiAssessor({ generate, timeoutMs: AI_TIMEOUT_MS });
    const { handle, log } = setup({ ai });
    const pending = handle(post({ text: demo[0]!.text }));
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS - 1);
    let settled = false;
    void pending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await degraded(await pending);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toMatchObject({ aiFailure: 'timeout' });
  });

  it('no AI configured gives a degraded 200 with aiFailure off', async () => {
    const { handle, log } = setup({ ai: undefined });
    await degraded(await handle(post({ text: demo[0]!.text })));
    expect(log.mock.calls[0]![0]).toMatchObject({ aiFailure: 'off' });
  });

  it('a working AI is not degraded and logs none', async () => {
    const ai: AiAssessor = {
      assess: vi.fn().mockResolvedValue(EMPTY_REVIEW) as (r: AiRequest) => Promise<never>,
    };
    const { handle, log } = setup({ ai });
    const body = AssessmentSchema.parse(await (await handle(post({ text: demo[0]!.text }))).json());
    expect(body.engine.degraded).toBe(false);
    expect(log.mock.calls[0]![0]).toMatchObject({ degraded: false, aiFailure: 'none' });
  });
});

describe('log line (AC-8)', () => {
  const scenarios: [string, SetupOptions, unknown][] = [
    ['success', {}, { text: SECRET_TEXT, url: 'https://evil.example/secret-path' }],
    [
      'ai failure',
      {
        ai: {
          assess: async () => {
            throw new AiAssessError({ code: 'provider', message: 'x' });
          },
        },
      },
      { text: SECRET_TEXT },
    ],
    ['invalid input', {}, { text: SECRET_TEXT, nope: 1 }],
    [
      'rate limited',
      { guard: { kind: 'deny', cause: 'rate', window: 'minute', retryAfterSeconds: 5 } },
      { text: SECRET_TEXT },
    ],
    ['unknown region', {}, { text: SECRET_TEXT, region: 'zz' }],
  ];

  it.each(scenarios)('writes exactly one metadata only line on %s', async (_label, opts, body) => {
    const { handle, log } = setup(opts);
    await handle(post(body));
    expect(log).toHaveBeenCalledTimes(1);
    const line = JSON.stringify(log.mock.calls[0]![0]);
    expect(line).not.toContain('SECRET-PAYLOAD');
    expect(line).not.toContain('evil.example');
    expect(log.mock.calls[0]![0]).toMatchObject({ route: 'analyze' });
  });

  it('carries the metadata fields from the spec on a success', async () => {
    const { handle, log } = setup();
    await handle(post({ text: demo[0]!.text, category: 'message' }));
    const line = log.mock.calls[0]![0] as Record<string, unknown>;
    expect(Object.keys(line).sort()).toEqual(
      [
        'aiFailure',
        'arcjet',
        'category',
        'confidence',
        'degraded',
        'inputType',
        'latencyMs',
        'linkCount',
        'linkIntelMs',
        'region',
        'risk',
        'route',
        'status',
        'textLength',
        'urlCount',
      ].sort(),
    );
    expect(line).toMatchObject({
      status: 200,
      arcjet: 'allow',
      region: 'global',
      textLength: demo[0]!.text.length,
    });
  });

  it('logs the deny reason', async () => {
    const { handle, log } = setup({ guard: { kind: 'deny', cause: 'bot' } });
    await handle(post({ text: 'hi' }));
    expect(log.mock.calls[0]![0]).toMatchObject({ status: 403, arcjet: 'deny:bot' });
  });

  it('measures latency with the injected clock', async () => {
    let t = 1000;
    const { handle, log } = setup({ now: () => (t += 25) });
    await handle(post({ text: 'hi' }));
    expect(log.mock.calls[0]![0]).toMatchObject({ latencyMs: 25 });
  });
});

describe('never fetches a submitted URL (AC-11)', () => {
  it('makes no network request while analysing a link', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { handle } = setup();
    await handle(post({ url: 'https://evil.example/login', text: 'click https://bit.ly/abc' }));
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe('link intel injection (AC-12)', () => {
  const LINK_TEXT =
    'Verify your account at https://paypa1-account-restore.help/login/SECRET-PATH-42 now';

  it('passes the links to the injected client, and logs only counts and timing', async () => {
    const inspect = vi.fn(async (urls: string[]) =>
      urls.map((input) => ({ input, hops: 0, safeBrowsing: 'unavailable' as const })),
    );
    let t = 0;
    const { handle, log } = setup({ urlIntel: { inspect }, now: () => (t += 40) });
    const res = await handle(post({ text: LINK_TEXT }));
    expect(res.status).toBe(200);
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(inspect.mock.calls[0]![0]).toHaveLength(1);
    const line = log.mock.calls[0]![0] as Record<string, unknown>;
    expect(line).toMatchObject({ linkCount: 1, urlCount: 1 });
    expect(typeof line.linkIntelMs).toBe('number');
    expect(JSON.stringify(line)).not.toContain('paypa1');
    expect(JSON.stringify(line)).not.toContain('SECRET-PATH');
  });

  it('logs zero links and zero time when the text has no link', async () => {
    const inspect = vi.fn(async () => []);
    const { handle, log } = setup({ urlIntel: { inspect } });
    await handle(post({ text: 'no links in this one' }));
    expect(inspect).not.toHaveBeenCalled();
    expect(log.mock.calls[0]![0]).toMatchObject({ linkCount: 0, linkIntelMs: 0 });
  });

  it('adds no new error response: a throwing client still gives a 200 with the offline result', async () => {
    const urlIntel = {
      inspect: vi.fn(async () => {
        throw new Error(`network down for ${LINK_TEXT}`);
      }),
    };
    const { handle, log } = setup({ urlIntel });
    const res = await handle(post({ text: LINK_TEXT }));
    expect(res.status).toBe(200);
    const body = AssessmentSchema.parse(await res.json());
    expect(body.links).toHaveLength(1);
    expect(body.links[0]!.shortener).toBe(false);
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET-PATH');
    expect(log.mock.calls[0]![0]).toMatchObject({ status: 200, linkCount: 1 });
  });

  it('carries the network facts into the Assessment links', async () => {
    const urlIntel = {
      inspect: vi.fn(async (urls: string[]) =>
        urls.map((input) => ({
          input,
          finalUrl: 'https://landing.example.org/page',
          hops: 2,
          domainAgeDays: 6,
          safeBrowsing: 'unavailable' as const,
        })),
      ),
    };
    const { handle } = setup({ urlIntel });
    const body = AssessmentSchema.parse(
      await (await handle(post({ text: 'See https://short.example.com/x' }))).json(),
    );
    expect(body.links[0]).toMatchObject({
      finalUrl: 'https://landing.example.org/page',
      hops: 2,
      domainAgeDays: 6,
    });
  });
});
