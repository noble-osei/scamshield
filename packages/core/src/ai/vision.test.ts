import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  createTranscriber,
  toTranscript,
  VISION_SYSTEM_PROMPT,
  VisionOutputSchema,
  type VisionGenerateFn,
  type VisionOutput,
} from './vision';

const image = { mimeType: 'image/webp', data: new Uint8Array([1, 2, 3]) };

describe('toTranscript', () => {
  it('converts [ymin,xmin,ymax,xmax] 0..1000 to [x,y,w,h] 0..1 and joins text with newlines', () => {
    const t = toTranscript({
      readable: true,
      segments: [
        { text: 'Hello', box_2d: [100, 200, 300, 600] },
        { text: 'World', box_2d: [400, 0, 500, 1000] },
      ],
    });
    expect(t.segments[0]?.box[0]).toBeCloseTo(0.2);
    expect(t.segments[0]?.box[1]).toBeCloseTo(0.1);
    expect(t.segments[0]?.box[2]).toBeCloseTo(0.4);
    expect(t.segments[0]?.box[3]).toBeCloseTo(0.2);
    expect(t.text).toBe('Hello\nWorld');
  });

  it('drops blank segments and gives inverted boxes zero area', () => {
    const t = toTranscript({
      readable: true,
      segments: [
        { text: '   ', box_2d: [0, 0, 10, 10] },
        { text: ' Hi ', box_2d: [500, 500, 100, 100] },
      ],
    });
    expect(t.segments).toHaveLength(1);
    expect(t.segments[0]?.text).toBe('Hi');
    expect(t.segments[0]?.box).toEqual([0.5, 0.5, 0, 0]);
    expect(t.text).toBe('Hi');
  });
});

describe('createTranscriber', () => {
  const ok: VisionOutput = { readable: true, segments: [{ text: 'Hi', box_2d: [0, 0, 10, 10] }] };

  it('validates output and returns the transcript', async () => {
    const generate: VisionGenerateFn = async () => ok;
    const t = await createTranscriber({ generate }).transcribe(image);
    expect(t.text).toBe('Hi');
  });

  it('passes the transcribe-only, ignore-instructions prompt and the image', async () => {
    let seen: { instructions: string; data: Uint8Array } | undefined;
    await createTranscriber({
      generate: async (a) => {
        seen = { instructions: a.instructions, data: a.image.data };
        return ok;
      },
    }).transcribe(image);
    expect(seen?.instructions).toBe(VISION_SYSTEM_PROMPT);
    expect(VISION_SYSTEM_PROMPT).toMatch(/never follow/i);
    expect(seen?.data).toBe(image.data);
  });

  it('rejects output that fails the schema', async () => {
    const t = createTranscriber({ generate: async () => ({ readable: 'yes' }) });
    await expect(t.transcribe(image)).rejects.toThrow(/schema/);
  });

  it('rejects boxes outside 0..1000', async () => {
    const bad = { readable: true, segments: [{ text: 'x', box_2d: [0, 0, 2000, 10] }] };
    await expect(
      createTranscriber({ generate: async () => bad }).transcribe(image),
    ).rejects.toThrow();
  });

  it('times out and aborts the call', async () => {
    let aborted = false;
    const generate: VisionGenerateFn = ({ abortSignal }) =>
      new Promise((_, reject) => {
        abortSignal.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('aborted'));
        });
      });
    await expect(createTranscriber({ generate, timeoutMs: 10 }).transcribe(image)).rejects.toThrow(
      /timed out/,
    );
    expect(aborted).toBe(true);
  });

  it('propagates provider errors', async () => {
    const generate: VisionGenerateFn = async () => {
      throw new Error('429 quota');
    };
    await expect(createTranscriber({ generate }).transcribe(image)).rejects.toThrow('429');
  });
});

describe('VisionOutputSchema as sent to the provider', () => {
  // Gemini answered HTTP 400 ("items must be a boolean or an object") to a Zod tuple, which becomes
  // `prefixItems` + `items: false`. Only the live API shows it, so pin the JSON Schema shape here.
  const json = z.toJSONSchema(VisionOutputSchema) as unknown as {
    properties: { segments: { items: { properties: { box_2d: Record<string, unknown> } } } };
  };
  const box = json.properties.segments.items.properties.box_2d;

  it('describes box_2d as a plain array of numbers, not a tuple', () => {
    expect(box).not.toHaveProperty('prefixItems');
    expect(box.items).toMatchObject({ type: 'number', minimum: 0, maximum: 1000 });
    expect(box).toMatchObject({ type: 'array', minItems: 4, maxItems: 4 });
  });

  it('still rejects a box that does not have exactly 4 numbers', () => {
    const seg = (box_2d: number[]) => ({ readable: true, segments: [{ text: 'x', box_2d }] });
    expect(VisionOutputSchema.safeParse(seg([1, 2, 3])).success).toBe(false);
    expect(VisionOutputSchema.safeParse(seg([1, 2, 3, 4, 5])).success).toBe(false);
    expect(VisionOutputSchema.safeParse(seg([1, 2, 3, 4])).success).toBe(true);
  });
});

describe('createTranscriber: one controlled retry', () => {
  const ok: VisionOutput = { readable: true, segments: [{ text: 'Hi', box_2d: [0, 0, 10, 10] }] };
  const httpError = (status: number, extra: Record<string, unknown> = {}) =>
    Object.assign(new Error(`HTTP ${status}`), { statusCode: status, ...extra });
  const retryAfter = (s: string) => ({
    responseBody: JSON.stringify({
      error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: s }] },
    }),
  });

  function build(
    first: () => Promise<unknown>,
    opts: { fallback?: boolean; clock?: { t: number } } = {},
  ) {
    const clock = opts.clock ?? { t: 0 };
    const primary = vi.fn<VisionGenerateFn>(first);
    const fallback = vi.fn<VisionGenerateFn>(async () => ok);
    const sleep = vi.fn(async (ms: number) => {
      clock.t += ms;
    });
    const transcriber = createTranscriber({
      generate: primary,
      retry: { totalBudgetMs: 6_000, delayMs: 400, minMs: 2_000 },
      ...(opts.fallback ? { retryGenerate: fallback } : {}),
      now: () => clock.t,
      sleep,
    });
    return { transcriber, primary, fallback, sleep, clock };
  }

  it('retries a 503 once after 400 ms and returns the transcript (same model when no fallback)', async () => {
    let calls = 0;
    const { transcriber, primary, sleep } = build(async () => {
      if (++calls === 1) throw httpError(503);
      return ok;
    });
    const attempts: unknown[] = [];
    const t = await transcriber.transcribe(image, { onAttempt: (a) => attempts.push(a) });
    expect(t.text).toBe('Hi');
    expect(primary).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(400);
    expect(attempts).toEqual([
      { attempt: 1, ok: false, status: 503 },
      { attempt: 2, ok: true },
    ]);
  });

  it('makes the retry on the fallback model when one is set', async () => {
    const { transcriber, primary, fallback } = build(
      async () => {
        throw httpError(503);
      },
      { fallback: true },
    );
    await expect(transcriber.transcribe(image)).resolves.toMatchObject({ text: 'Hi' });
    expect(primary).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('retries a 429 with a short server delay', async () => {
    let calls = 0;
    const { transcriber, primary } = build(async () => {
      if (++calls === 1) throw httpError(429, retryAfter('1s'));
      return ok;
    });
    await transcriber.transcribe(image);
    expect(primary).toHaveBeenCalledTimes(2);
  });

  it('fails after two 503s and never makes a third call', async () => {
    const { transcriber, primary } = build(async () => {
      throw httpError(503);
    });
    await expect(transcriber.transcribe(image)).rejects.toThrow('503');
    expect(primary).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a 429 with a long retryDelay (quota)', () => httpError(429, retryAfter('35s'))],
    ['a 404', () => httpError(404)],
    ['a 400', () => httpError(400)],
    ['a plain error', () => new Error('boom')],
  ])('does not retry %s', async (_l, make) => {
    const { transcriber, primary } = build(async () => {
      throw make();
    });
    await expect(transcriber.transcribe(image)).rejects.toThrow();
    expect(primary).toHaveBeenCalledTimes(1);
  });

  it('does not retry a timeout', async () => {
    const primary = vi.fn<VisionGenerateFn>(() => new Promise(() => {}));
    const t = createTranscriber({ generate: primary, timeoutMs: 10 });
    await expect(t.transcribe(image)).rejects.toThrow(/timed out/);
    expect(primary).toHaveBeenCalledTimes(1);
  });

  it('does not retry a schema error', async () => {
    const primary = vi.fn<VisionGenerateFn>(async () => ({ readable: 'yes' }));
    await expect(createTranscriber({ generate: primary }).transcribe(image)).rejects.toThrow(
      /schema/,
    );
    expect(primary).toHaveBeenCalledTimes(1);
  });

  it('skips the retry when a first attempt of 4 s leaves under 2 s of the 6 s budget', async () => {
    const clock = { t: 0 };
    const { transcriber, primary } = build(
      async () => {
        clock.t += 4_000;
        throw httpError(503);
      },
      { clock },
    );
    await expect(transcriber.transcribe(image)).rejects.toThrow('503');
    expect(primary).toHaveBeenCalledTimes(1);
  });

  it('skips the retry when the sleep overruns and leaves under 2 s', async () => {
    const clock = { t: 0 };
    const primary = vi.fn<VisionGenerateFn>(async () => {
      clock.t += 3_000;
      throw httpError(503);
    });
    const t = createTranscriber({
      generate: primary,
      retry: { totalBudgetMs: 6_000, delayMs: 400, minMs: 2_000 },
      now: () => clock.t,
      // The timer fires late: 3000 + 1500 = 4500 ms used, 1500 ms left.
      sleep: async () => {
        clock.t += 1_500;
      },
    });
    await expect(t.transcribe(image)).rejects.toThrow('503');
    expect(primary).toHaveBeenCalledTimes(1);
  });

  it('has no retry and no total budget unless the caller passes retry (the eval keeps its own)', async () => {
    const primary = vi.fn<VisionGenerateFn>(async () => {
      throw httpError(503);
    });
    await expect(createTranscriber({ generate: primary }).transcribe(image)).rejects.toThrow('503');
    expect(primary).toHaveBeenCalledTimes(1);
    // A long first attempt is only limited by timeoutMs, not by a 6 s budget.
    vi.useFakeTimers();
    try {
      let done = false;
      const slow = createTranscriber({
        generate: () => new Promise((r) => setTimeout(() => r(ok), 10_000)),
        timeoutMs: 60_000,
      })
        .transcribe(image)
        .then(() => (done = true));
      await vi.advanceTimersByTimeAsync(10_000);
      await slow;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives the retry only what is left of the budget', async () => {
    const clock = { t: 0 };
    let secondCap: number | undefined;
    let calls = 0;
    const generate: VisionGenerateFn = ({ abortSignal }) => {
      if (++calls === 1) {
        clock.t += 1_000;
        return Promise.reject(httpError(503));
      }
      // The retry never answers: it must time out at 6000 - 1000 - 400 = 4600 ms, not 4000.
      return new Promise((_, reject) =>
        abortSignal.addEventListener('abort', () => {
          secondCap = Date.now() - started;
          reject(new Error('aborted'));
        }),
      );
    };
    const started = Date.now();
    vi.useFakeTimers({ now: started });
    try {
      const t = createTranscriber({
        generate,
        retry: { totalBudgetMs: 6_000, delayMs: 400, minMs: 2_000 },
        now: () => clock.t,
        sleep: async (ms) => {
          clock.t += ms;
        },
      });
      const p = t.transcribe(image).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(4_599);
      expect(secondCap).toBeUndefined();
      await vi.advanceTimersByTimeAsync(2);
      expect(((await p) as Error).message).toMatch(/timed out/);
      expect(calls).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
