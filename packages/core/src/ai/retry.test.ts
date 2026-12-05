import { describe, expect, it } from 'vitest';
import {
  classifyProviderError,
  createThrottle,
  ModelNotFoundError,
  parseRetryDelayMs,
  withFreeTierLimits,
  withRetry,
} from './retry';
import type { GenerateFn } from './assessor';

/** An SDK-shaped HTTP error. */
function httpError(statusCode: number, body?: unknown, headers?: Record<string, string>) {
  return Object.assign(new Error(`HTTP ${statusCode}`), {
    statusCode,
    responseBody: body === undefined ? undefined : JSON.stringify(body),
    responseHeaders: headers,
  });
}
const retryInfo = (delay: string) => ({
  error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay }] },
});

/** A fake clock: sleep advances it, and every sleep is recorded. */
function fakeClock() {
  const sleeps: number[] = [];
  let t = 1_000;
  return {
    sleeps,
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
  };
}

describe('parseRetryDelayMs', () => {
  it('reads Gemini RetryInfo', () => {
    expect(parseRetryDelayMs({ body: JSON.stringify(retryInfo('35s')) })).toBe(35_000);
    expect(parseRetryDelayMs({ body: JSON.stringify(retryInfo('2.5s')) })).toBe(2_500);
  });
  it('falls back to retry-after and to the message text', () => {
    expect(parseRetryDelayMs({ headers: { 'retry-after': '12' } })).toBe(12_000);
    expect(parseRetryDelayMs({ message: 'Please retry in 7.2s.' })).toBe(7_200);
  });
  it('returns undefined when there is nothing to read', () => {
    expect(parseRetryDelayMs({ body: 'not json', message: 'boom' })).toBeUndefined();
  });
});

describe('classifyProviderError', () => {
  it('maps statuses', () => {
    expect(classifyProviderError(httpError(429)).kind).toBe('rate-limit');
    expect(classifyProviderError(httpError(503)).kind).toBe('unavailable');
    expect(classifyProviderError(httpError(404)).kind).toBe('not-found');
    expect(classifyProviderError(httpError(400)).kind).toBe('other');
    expect(classifyProviderError(new Error('x')).kind).toBe('other');
  });
  it('finds the HTTP error inside an SDK RetryError and keeps its retry delay', () => {
    const wrapped = Object.assign(new Error('Failed after 3 attempts'), {
      lastError: httpError(429, retryInfo('9s')),
    });
    expect(classifyProviderError(wrapped)).toEqual({
      kind: 'rate-limit',
      status: 429,
      retryDelayMs: 9_000,
    });
  });
});

describe('withRetry', () => {
  const base = { model: 'm' };

  it('returns the value without sleeping when the first call works', async () => {
    const clock = fakeClock();
    await expect(withRetry(async () => 'ok', { ...base, sleep: clock.sleep })).resolves.toBe('ok');
    expect(clock.sleeps).toEqual([]);
  });

  it('backs off exponentially on 429 and 503, then succeeds', async () => {
    const clock = fakeClock();
    const errors = [httpError(429), httpError(503)];
    const events: number[] = [];
    const value = await withRetry(
      async () => {
        const e = errors.shift();
        if (e) throw e;
        return 'done';
      },
      { ...base, sleep: clock.sleep, onRetry: (e) => events.push(e.attempt) },
    );
    expect(value).toBe('done');
    expect(clock.sleeps).toEqual([4_000, 8_000]);
    expect(events).toEqual([1, 2]);
  });

  it("honours the server's retry delay instead of the backoff", async () => {
    const clock = fakeClock();
    let calls = 0;
    await withRetry(
      async () => {
        calls += 1;
        if (calls === 1) throw httpError(429, retryInfo('31s'));
        return 1;
      },
      { ...base, sleep: clock.sleep },
    );
    expect(clock.sleeps).toEqual([31_000]);
  });

  it('gives up after 3 retries (4 attempts) and rethrows the original error', async () => {
    const clock = fakeClock();
    let calls = 0;
    const given: string[] = [];
    const err = httpError(503);
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw err;
        },
        { ...base, sleep: clock.sleep, onGiveUp: (_f, reason) => given.push(reason) },
      ),
    ).rejects.toBe(err);
    expect(calls).toBe(4);
    expect(clock.sleeps).toEqual([4_000, 8_000, 16_000]);
    expect(given).toEqual(['retries-exhausted']);
  });

  it('caps the backoff', async () => {
    const clock = fakeClock();
    await expect(
      withRetry(
        async () => {
          throw httpError(429);
        },
        { ...base, sleep: clock.sleep, maxRetries: 5, baseDelayMs: 30_000, maxDelayMs: 40_000 },
      ),
    ).rejects.toThrow();
    expect(clock.sleeps).toEqual([30_000, 40_000, 40_000, 40_000, 40_000]);
  });

  it('does not wait for a retry delay longer than the cap (a daily quota)', async () => {
    const clock = fakeClock();
    let calls = 0;
    const given: string[] = [];
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw httpError(429, retryInfo('66285s'));
        },
        { ...base, sleep: clock.sleep, onGiveUp: (_f, reason) => given.push(reason) },
      ),
    ).rejects.toThrow();
    expect(calls).toBe(1);
    expect(clock.sleeps).toEqual([]);
    expect(given).toEqual(['delay-too-long']);
  });

  it('fails fast on 404 with a message naming the model, without retrying', async () => {
    const clock = fakeClock();
    let calls = 0;
    const run = withRetry(
      async () => {
        calls += 1;
        throw httpError(404);
      },
      { model: 'gemini-old-1', sleep: clock.sleep },
    );
    await expect(run).rejects.toBeInstanceOf(ModelNotFoundError);
    await expect(run).rejects.toThrow(/gemini-old-1.*AI_MODEL.*docs\/env\.md/s);
    expect(calls).toBe(1);
    expect(clock.sleeps).toEqual([]);
  });

  it('passes other errors through untouched, without retrying', async () => {
    const clock = fakeClock();
    let calls = 0;
    const err = httpError(400);
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw err;
        },
        { ...base, sleep: clock.sleep },
      ),
    ).rejects.toBe(err);
    expect(calls).toBe(1);
  });
});

describe('createThrottle', () => {
  it('spaces call starts by 60000/rpm', async () => {
    const clock = fakeClock();
    const wait = createThrottle({ rpm: 8, now: clock.now, sleep: clock.sleep });
    await wait(); // first call goes straight away
    await wait();
    await wait();
    expect(clock.sleeps).toEqual([7_500, 7_500]);
  });
  it('does not sleep when calls are already far enough apart', async () => {
    const clock = fakeClock();
    const wait = createThrottle({ rpm: 60, now: clock.now, sleep: clock.sleep });
    await wait();
    await clock.sleep(5_000);
    clock.sleeps.length = 0;
    await wait();
    expect(clock.sleeps).toEqual([]);
  });
  it('measures the next slot from when the wait actually ended (late timers)', async () => {
    const clock = fakeClock();
    let late = 0;
    const lateSleep = async (ms: number) => {
      await clock.sleep(ms + late); // the timer resumes late
    };
    const wait = createThrottle({ rpm: 8, now: clock.now, sleep: lateSleep });
    await wait();
    late = 2_000;
    await wait(); // waits 7.5 s, resumes 2 s late
    late = 0;
    clock.sleeps.length = 0;
    await wait(); // still a full 7.5 s after the late start, not 5.5 s
    expect(clock.sleeps).toEqual([7_500]);
  });
  it('serves concurrent callers one at a time', async () => {
    const clock = fakeClock();
    const wait = createThrottle({ rpm: 8, now: clock.now, sleep: clock.sleep });
    await Promise.all([wait(), wait(), wait()]);
    expect(clock.sleeps).toEqual([7_500, 7_500]);
  });
  it('rejects a non-positive or non-finite rpm', () => {
    const clock = fakeClock();
    for (const rpm of [0, -1, Number.NaN, Infinity]) {
      expect(() => createThrottle({ rpm, now: clock.now, sleep: clock.sleep })).toThrow(RangeError);
    }
  });
});

describe('cancellation', () => {
  it('a cancelled item stops after backoff and never calls generate again', async () => {
    const controller = new AbortController();
    let calls = 0;
    const generate: GenerateFn = async () => {
      calls += 1;
      throw httpError(503);
    };
    const limited = withFreeTierLimits(generate, {
      model: 'm',
      rpm: 600,
      now: () => 0,
      sleep: async () => controller.abort(), // the item times out during the backoff
    });
    const args = { abortSignal: controller.signal } as Parameters<GenerateFn>[0];
    await expect(limited(args)).rejects.toBeDefined();
    expect(calls).toBe(1);
  });
  it('a cancelled caller does not consume or move the throttle schedule', async () => {
    const clock = fakeClock();
    const wait = createThrottle({ rpm: 8, now: clock.now, sleep: clock.sleep });
    await wait();
    const controller = new AbortController();
    controller.abort();
    await expect(wait(controller.signal)).rejects.toBeDefined();
    await wait(); // still the first wait after the first call: 7.5 s
    expect(clock.sleeps).toEqual([7_500]);
  });
});

describe('withFreeTierLimits', () => {
  it('paces every attempt, retries included', async () => {
    const clock = fakeClock();
    let calls = 0;
    const generate: GenerateFn = async () => {
      calls += 1;
      if (calls === 1) throw httpError(429, retryInfo('1s'));
      return { ok: true };
    };
    const limited = withFreeTierLimits(generate, {
      model: 'm',
      rpm: 30, // 2 s apart
      now: clock.now,
      sleep: clock.sleep,
    });
    const args = {} as Parameters<GenerateFn>[0];
    await expect(limited(args)).resolves.toEqual({ ok: true });
    // attempt 1 at once (fails) -> sleep 1 s (server delay) -> attempt 2 throttled to 2 s after attempt 1
    expect(clock.sleeps).toEqual([1_000, 1_000]);
    expect(calls).toBe(2);
  });
});
