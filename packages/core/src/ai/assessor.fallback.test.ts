import { describe, expect, it, vi } from 'vitest';
import type { AiAttempt, AiRequest, AiReview } from '../types';
import { AiAssessError, AiSchemaError, createAiAssessor, type GenerateFn } from './assessor';

const TEXT = 'URGENT: your MoMo is blocked. Send your PIN to 0244000000 to unblock.';

function makeReq(over: Partial<AiRequest> = {}): AiRequest {
  return {
    text: TEXT,
    inputType: 'text',
    category: 'message',
    region: 'gh',
    regionSummary: 'Common MoMo scams.',
    ruleHits: [
      {
        indicatorId: 'credential-request',
        severity: 'critical',
        weight: 10,
        source: 'rule',
        evidence: [{ kind: 'text', quote: 'Send your PIN', start: 38, end: 51 }],
        matchedKeywords: ['pin'],
        matchedFeatures: [],
      },
      {
        indicatorId: 'urgency',
        severity: 'medium',
        weight: 2,
        source: 'rule',
        evidence: [{ kind: 'text', quote: 'URGENT', start: 0, end: 6 }],
        matchedKeywords: ['urgent'],
        matchedFeatures: [],
      },
    ],
    links: [],
    ...over,
  };
}

function makeReview(over: Partial<AiReview> = {}): AiReview {
  return {
    hitReviews: [
      { indicatorId: 'credential-request', verdict: 'confirm', reason: 'Asks for a PIN.' },
      { indicatorId: 'urgency', verdict: 'reject', reason: 'Normal notice wording.' },
    ],
    extraFlags: [
      {
        slug: 'fake-block-threat',
        title: 'Threatens to block the account',
        why: 'It uses a threat to rush you.',
        severity: 'high',
        quotes: ['your MoMo is blocked'],
      },
    ],
    claims: [],
    summary: 'The message asks for your PIN. That is a warning sign.',
    ...over,
  };
}

const httpError = (status: number, message = `HTTP ${status}`) =>
  Object.assign(new Error(message), { statusCode: status });

function build(opts: {
  primary: GenerateFn;
  fallback?: GenerateFn;
  clock?: { t: number };
  timeoutMs?: number;
}) {
  const primary = vi.fn<GenerateFn>(opts.primary);
  const fallback = vi.fn<GenerateFn>(opts.fallback ?? (async () => makeReview()));
  const clock = opts.clock ?? { t: 0 };
  const assessor = createAiAssessor({
    generate: primary,
    provider: 'anthropic',
    fallbackGenerate: fallback,
    fallbackProvider: 'google',
    now: () => clock.t,
    nonce: () => 'n',
    ...(opts.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}),
  });
  return { assessor, primary, fallback, clock };
}

describe('assessor fallback', () => {
  it('makes one fallback call after a provider error and reports both providers', async () => {
    const { assessor, primary, fallback } = build({
      primary: async () => {
        throw httpError(503);
      },
    });
    const attempts: AiAttempt[] = [];
    const result = await assessor.assessSafe(makeReq(), { onAttempt: (a) => attempts.push(a) });
    expect(result.ok).toBe(true);
    expect(result).toMatchObject({ provider: 'google' });
    expect([primary.mock.calls.length, fallback.mock.calls.length]).toEqual([1, 1]);
    expect(attempts).toEqual([
      { attempt: 1, ok: false, provider: 'anthropic', status: 503 },
      { attempt: 2, ok: true, provider: 'google' },
    ]);
  });

  it('reports the provider that answered when the primary works', async () => {
    const { assessor, fallback } = build({ primary: async () => makeReview() });
    const attempts: AiAttempt[] = [];
    const result = await assessor.assessSafe(makeReq(), { onAttempt: (a) => attempts.push(a) });
    expect(result).toMatchObject({ ok: true, provider: 'anthropic' });
    expect(fallback).not.toHaveBeenCalled();
    expect(attempts).toEqual([{ attempt: 1, ok: true, provider: 'anthropic' }]);
  });

  it.each([
    ['credit balance', () => httpError(400, 'Your credit balance is too low')],
    ['auth', () => httpError(401)],
    ['429', () => httpError(429)],
    ['500', () => httpError(500)],
    ['network', () => new Error('fetch failed')],
  ])('falls back after a %s error', async (_l, make) => {
    const { assessor, fallback } = build({
      primary: async () => {
        throw make();
      },
    });
    expect((await assessor.assessSafe(makeReq())).ok).toBe(true);
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('does not fall back after a schema error (SDK or our validation)', async () => {
    for (const primary of [
      async () => {
        throw new AiSchemaError();
      },
      async () => ({ nope: true }),
    ]) {
      const { assessor, fallback } = build({ primary });
      const result = await assessor.assessSafe(makeReq());
      expect(result).toMatchObject({ ok: false, error: { code: 'schema' } });
      expect(fallback).not.toHaveBeenCalled();
    }
  });

  it('does not fall back after a timeout', async () => {
    const { assessor, fallback } = build({ primary: () => new Promise(() => {}), timeoutMs: 20 });
    expect(await assessor.assessSafe(makeReq())).toMatchObject({
      ok: false,
      error: { code: 'timeout' },
    });
    expect(fallback).not.toHaveBeenCalled();
  });

  it('falls back only when at least 2 s of the cap is left', async () => {
    for (const [spent, expected] of [
      [7_900, 1],
      [8_100, 0],
    ] as const) {
      const clock = { t: 0 };
      const { assessor, fallback } = build({
        primary: async () => {
          clock.t += spent;
          throw httpError(503);
        },
        clock,
      });
      await assessor.assessSafe(makeReq());
      expect(fallback).toHaveBeenCalledTimes(expected);
    }
  });

  it('gives the fallback only what is left of the cap, not a fresh cap', async () => {
    const clock = { t: 0 };
    const seen: number[] = [];
    const { assessor } = build({
      primary: async () => {
        clock.t += 6_000;
        throw httpError(503);
      },
      fallback: () => {
        seen.push(10_000 - clock.t);
        return new Promise(() => {});
      },
      clock,
      timeoutMs: 10_000,
    });
    vi.useFakeTimers();
    try {
      const run = assessor.assessSafe(makeReq());
      await vi.advanceTimersByTimeAsync(3_999);
      let settled = false;
      void run.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(await run).toMatchObject({ ok: false, error: { code: 'timeout' } });
      expect(seen).toEqual([4_000]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never makes more than two calls and degrades as today when both fail', async () => {
    const { assessor, primary, fallback } = build({
      primary: async () => {
        throw httpError(503);
      },
      fallback: async () => {
        throw httpError(429);
      },
    });
    const attempts: AiAttempt[] = [];
    const result = await assessor.assessSafe(makeReq(), { onAttempt: (a) => attempts.push(a) });
    expect(result).toMatchObject({ ok: false, error: { code: 'provider', status: 429 } });
    expect([primary.mock.calls.length, fallback.mock.calls.length]).toEqual([1, 1]);
    expect(attempts.at(-1)).toEqual({ attempt: 2, ok: false, provider: 'google', status: 429 });
    // `assess` throws, which `analyze()` turns into the degraded path.
    await expect(assessor.assess(makeReq())).rejects.toBeInstanceOf(AiAssessError);
  });

  it('the fallback answer is validated like any other (quotes not in the input are dropped)', async () => {
    const bad = makeReview({
      extraFlags: [
        { slug: 'x', title: 't', why: 'w', severity: 'high', quotes: ['not in the text'] },
      ],
    });
    const { assessor } = build({
      primary: async () => {
        throw httpError(500);
      },
      fallback: async () => bad,
    });
    const result = await assessor.assessSafe(makeReq());
    expect(result).toMatchObject({ ok: true, review: { extraFlags: [] } });
  });

  it('without a fallback it behaves as before: one call, provider error returned', async () => {
    const generate = vi.fn<GenerateFn>(async () => {
      throw httpError(503);
    });
    const result = await createAiAssessor({ generate }).assessSafe(makeReq());
    expect(result).toMatchObject({ ok: false, error: { code: 'provider', status: 503 } });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('an observer that throws neither fails a good answer nor triggers the fallback', async () => {
    const { assessor, primary, fallback } = build({ primary: async () => makeReview() });
    const result = await assessor.assessSafe(makeReq(), {
      onAttempt: () => {
        throw new Error('observer broke');
      },
    });
    expect(result).toMatchObject({ ok: true, provider: 'anthropic' });
    expect([primary.mock.calls.length, fallback.mock.calls.length]).toEqual([1, 0]);
  });

  it('an observer that throws on a failure still lets the typed error come back', async () => {
    const generate = vi.fn<GenerateFn>(async () => {
      throw httpError(503);
    });
    const result = await createAiAssessor({ generate }).assessSafe(makeReq(), {
      onAttempt: () => {
        throw new Error('observer broke');
      },
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'provider', status: 503 } });
  });

  it('a throwing onDebug does not turn a valid review into a failure', async () => {
    const bad = makeReview({
      extraFlags: [
        { slug: 'x', title: 'X', why: 'y', severity: 'high', quotes: ['not in the text'] },
      ],
    });
    const result = await createAiAssessor({
      generate: async () => bad,
      onDebug: () => {
        throw new Error('debug broke');
      },
    }).assessSafe(makeReq());
    expect(result).toMatchObject({ ok: true });
  });
});
