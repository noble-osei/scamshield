import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConcurrencyLimiter, IMAGE_CONCURRENCY, IMAGE_QUEUE_WAIT_MS } from './limiter';

function gate() {
  let open!: () => void;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
}

describe('createConcurrencyLimiter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('defaults to 2 at a time and a 2 s wait', () => {
    expect(IMAGE_CONCURRENCY).toBe(2);
    expect(IMAGE_QUEUE_WAIT_MS).toBe(2000);
  });

  it('runs two at once, makes the third wait, and runs it when a slot frees', async () => {
    const limiter = createConcurrencyLimiter();
    const gates = [gate(), gate()];
    let running = 0;
    let peak = 0;
    const task = (g?: ReturnType<typeof gate>) => async () => {
      running += 1;
      peak = Math.max(peak, running);
      await g?.promise;
      running -= 1;
      return 'done';
    };
    const a = limiter.run(task(gates[0]));
    const b = limiter.run(task(gates[1]));
    const c = limiter.run(task());
    await vi.advanceTimersByTimeAsync(1500);
    expect(running).toBe(2);
    gates[0]!.open();
    expect(await c).toEqual({ ok: true, value: 'done' });
    gates[1]!.open();
    await Promise.all([a, b]);
    expect(peak).toBe(2);
  });

  it('turns the third away after 2 s without running it', async () => {
    const limiter = createConcurrencyLimiter();
    const g = gate();
    void limiter.run(() => g.promise);
    void limiter.run(() => g.promise);
    const task = vi.fn(async () => 1);
    let result: unknown;
    void limiter.run(task).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(1999);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2);
    expect(result).toEqual({ ok: false });
    expect(task).not.toHaveBeenCalled();
    g.open();
  });

  it('a turned-away waiter does not take a later slot', async () => {
    const limiter = createConcurrencyLimiter();
    const g = gate();
    void limiter.run(() => g.promise);
    void limiter.run(() => g.promise);
    const late = limiter.run(async () => 'late');
    await vi.advanceTimersByTimeAsync(2001);
    expect(await late).toEqual({ ok: false });
    g.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(await limiter.run(async () => 'next')).toEqual({ ok: true, value: 'next' });
  });

  it('frees the slot when a task throws', async () => {
    const limiter = createConcurrencyLimiter({ max: 1 });
    await expect(
      limiter.run(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await limiter.run(async () => 'ok')).toEqual({ ok: true, value: 'ok' });
  });
});
