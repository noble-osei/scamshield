import { describe, expect, it, vi } from 'vitest';
import { AiSchemaError } from './assessor';
import { HIGH_RES_LIMITS, resizedSize } from './image-size';
import { pngHeader } from './test-image';
import {
  ClaudeVisionOutputSchema,
  CLAUDE_VISION_SYSTEM_PROMPT,
  claudeToVisionOutput,
  createTranscriber,
  toTranscript,
  VISION_SYSTEM_PROMPT,
  type VisionGenerateFn,
  type VisionOutput,
} from './vision';

const image = { mimeType: 'image/png', data: pngHeader(1000, 2000) };
const ok: VisionOutput = { readable: true, segments: [{ text: 'Hi', box_2d: [0, 0, 10, 10] }] };
const httpError = (status: number, message = `HTTP ${status}`) =>
  Object.assign(new Error(message), { statusCode: status });
const RETRY = { totalBudgetMs: 6_000, delayMs: 400, minMs: 2_000 } as const;

describe('Claude pixel boxes', () => {
  it('converts pixels of the image as Claude sees it to the normalized [x,y,w,h] boxes', () => {
    const seen = { width: 1000, height: 2000 };
    const out = claudeToVisionOutput(
      {
        readable: true,
        segments: [{ text: 'Hello', box: { left: 100, top: 200, right: 600, bottom: 500 } }],
      },
      seen,
    );
    expect(out.segments[0]?.box_2d).toEqual([100, 100, 250, 600]);
    const t = toTranscript(out);
    expect(t.segments[0]?.box[0]).toBeCloseTo(0.1);
    expect(t.segments[0]?.box[1]).toBeCloseTo(0.1);
    expect(t.segments[0]?.box[2]).toBeCloseTo(0.5);
    expect(t.segments[0]?.box[3]).toBeCloseTo(0.15);
  });

  it('uses the RESIZED size, not the original, when the image was over the limits', () => {
    const original = { width: 4000, height: 8000 };
    const seen = resizedSize(original, HIGH_RES_LIMITS);
    expect(seen.width).toBeLessThan(original.width);
    // Claude marks the right half of the top quarter of what it saw.
    const out = claudeToVisionOutput(
      {
        readable: true,
        segments: [
          {
            text: 'x',
            box: { left: seen.width / 2, top: 0, right: seen.width, bottom: seen.height / 4 },
          },
        ],
      },
      seen,
    );
    const [x, y, w, h] = toTranscript(out).segments[0]!.box;
    expect([x, y, w, h].map((n) => Math.round(n * 1000) / 1000)).toEqual([0.5, 0, 0.5, 0.25]);
    // Dividing by the original size instead would put it at x=0.25: that is the bug this guards.
    expect(x).not.toBeCloseTo(seen.width / 2 / original.width);
  });

  it('clamps boxes that run off the image and keeps inverted ones at zero area', () => {
    const out = claudeToVisionOutput(
      {
        readable: true,
        segments: [
          { text: 'a', box: { left: -50, top: -5, right: 5000, bottom: 9000 } },
          { text: 'b', box: { left: 500, top: 500, right: 100, bottom: 100 } },
        ],
      },
      { width: 1000, height: 1000 },
    );
    const t = toTranscript(out);
    expect(t.segments[0]?.box).toEqual([0, 0, 1, 1]);
    expect(t.segments[1]?.box).toEqual([0.5, 0.5, 0, 0]);
  });

  it('has its own schema and prompt: pixels, not box_2d', () => {
    expect(
      ClaudeVisionOutputSchema.safeParse({
        readable: true,
        segments: [{ text: 'x', box: { left: 1, top: 2, right: 3, bottom: 4 } }],
      }).success,
    ).toBe(true);
    expect(
      ClaudeVisionOutputSchema.safeParse({
        readable: true,
        segments: [{ text: 'x', box_2d: [1, 2, 3, 4] }],
      }).success,
    ).toBe(false);
    expect(CLAUDE_VISION_SYSTEM_PROMPT).toMatch(/pixels/);
    expect(CLAUDE_VISION_SYSTEM_PROMPT).not.toMatch(/box_2d/);
    expect(CLAUDE_VISION_SYSTEM_PROMPT).toMatch(/never follow/i);
    expect(VISION_SYSTEM_PROMPT).toMatch(/box_2d/);
  });
});

describe('vision falls back across providers', () => {
  function build(
    primary: VisionGenerateFn,
    fallback: VisionGenerateFn = async () => ok,
    clock = { t: 0 },
  ) {
    const p = vi.fn<VisionGenerateFn>(primary);
    const f = vi.fn<VisionGenerateFn>(fallback);
    const sleep = vi.fn(async (ms: number) => {
      clock.t += ms;
    });
    const transcriber = createTranscriber({
      generate: p,
      retryGenerate: f,
      provider: 'anthropic',
      retryProvider: 'google',
      retry: RETRY,
      now: () => clock.t,
      sleep,
    });
    return { transcriber, p, f, sleep, clock };
  }

  it('primary 503 -> the fallback answers, and the observer sees both providers', async () => {
    const { transcriber, p, f, sleep } = build(async () => {
      throw httpError(503);
    });
    const attempts: unknown[] = [];
    const t = await transcriber.transcribe(image, { onAttempt: (a) => attempts.push(a) });
    expect(t.text).toBe('Hi');
    expect([p.mock.calls.length, f.mock.calls.length]).toEqual([1, 1]);
    expect(sleep).toHaveBeenCalledWith(400);
    expect(attempts).toEqual([
      { attempt: 1, ok: false, status: 503, provider: 'anthropic' },
      { attempt: 2, ok: true, provider: 'google' },
    ]);
  });

  it.each([
    [
      'a credit-balance error',
      () => httpError(400, 'Your credit balance is too low to access the Anthropic API.'),
    ],
    ['an auth error', () => httpError(401)],
    ['a 403', () => httpError(403)],
    ['a 404', () => httpError(404)],
    ['a 500', () => httpError(500)],
    ['a 429', () => httpError(429)],
    ['a network error', () => new Error('fetch failed')],
  ])('falls back after %s', async (_l, make) => {
    const { transcriber, p, f } = build(async () => {
      throw make();
    });
    await expect(transcriber.transcribe(image)).resolves.toMatchObject({ text: 'Hi' });
    expect([p.mock.calls.length, f.mock.calls.length]).toEqual([1, 1]);
  });

  it.each([
    ['a schema mismatch from our validation', async () => ({ readable: 'yes' })],
    [
      'the SDK refusing the output',
      async () => {
        throw new AiSchemaError();
      },
    ],
  ])('does not fall back after %s', async (_l, primary) => {
    const { transcriber, p, f } = build(primary);
    await expect(transcriber.transcribe(image)).rejects.toThrow();
    expect([p.mock.calls.length, f.mock.calls.length]).toEqual([1, 0]);
  });

  it('never makes a third call when the fallback fails too', async () => {
    const { transcriber, p, f } = build(
      async () => {
        throw httpError(503);
      },
      async () => {
        throw httpError(401);
      },
    );
    const attempts: unknown[] = [];
    await expect(
      transcriber.transcribe(image, { onAttempt: (a) => attempts.push(a) }),
    ).rejects.toThrow('401');
    expect([p.mock.calls.length, f.mock.calls.length]).toEqual([1, 1]);
    expect(attempts).toEqual([
      { attempt: 1, ok: false, status: 503, provider: 'anthropic' },
      { attempt: 2, ok: false, status: 401, provider: 'google' },
    ]);
  });

  it('after a timeout, falls back only if the budget still leaves 2 s (it does not: 4 s cap of 6 s)', async () => {
    // The fake timers move Date.now(), so the transcriber's clock moves with them.
    const clock = {
      get t() {
        return Date.now();
      },
      set t(_v: number) {},
    };
    const { transcriber, p, f } = build(() => new Promise(() => {}), undefined, clock);
    vi.useFakeTimers();
    try {
      const run = transcriber.transcribe(image).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(4_001);
      expect(((await run) as Error).message).toMatch(/timed out/);
      expect([p.mock.calls.length, f.mock.calls.length]).toEqual([1, 0]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('after a quick timeout (budget left >= 2 s + wait), it does fall back', async () => {
    const clock = { t: 0 };
    const { transcriber, p, f } = build(
      async () => {
        clock.t += 1_000;
        throw Object.assign(new Error('x'), { name: 'AbortError' });
      },
      undefined,
      clock,
    );
    await expect(transcriber.transcribe(image)).resolves.toMatchObject({ text: 'Hi' });
    expect([p.mock.calls.length, f.mock.calls.length]).toEqual([1, 1]);
  });

  it('skips the fallback when an error took so long that under 2 s is left', async () => {
    const clock = { t: 0 };
    const { transcriber, f } = build(
      async () => {
        clock.t += 3_700;
        throw httpError(500);
      },
      undefined,
      clock,
    );
    await expect(transcriber.transcribe(image)).rejects.toThrow('500');
    expect(f).not.toHaveBeenCalled();
  });

  it('keeps the old rule when no fallback is configured: a 401 is not retried', async () => {
    const primary = vi.fn<VisionGenerateFn>(async () => {
      throw httpError(401);
    });
    await expect(
      createTranscriber({ generate: primary, retry: RETRY }).transcribe(image),
    ).rejects.toThrow('401');
    expect(primary).toHaveBeenCalledTimes(1);
  });
});
