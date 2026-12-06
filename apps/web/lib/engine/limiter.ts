/** Image sanitizing is CPU and memory heavy: at most this many run at once per function instance. */
export const IMAGE_CONCURRENCY = 2;
/** A request waits this long for a free slot, then gives up. */
export const IMAGE_QUEUE_WAIT_MS = 2000;

export type Limited<T> = { ok: true; value: T } | { ok: false };

export interface ConcurrencyLimiter {
  /** Runs `task` when a slot is free. `{ ok: false }` if none freed up within the wait. */
  run<T>(task: () => Promise<T>): Promise<Limited<T>>;
}

interface Waiter {
  grant: () => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * In-process only, so the cap holds per instance, not across the fleet. Waiters are served in
 * order. A slot is always handed on when a task ends, even if it threw.
 */
export function createConcurrencyLimiter(
  options: {
    max?: number;
    waitMs?: number;
  } = {},
): ConcurrencyLimiter {
  const max = options.max ?? IMAGE_CONCURRENCY;
  const waitMs = options.waitMs ?? IMAGE_QUEUE_WAIT_MS;
  let active = 0;
  const queue: Waiter[] = [];

  function release(): void {
    const next = queue.shift();
    if (next) {
      clearTimeout(next.timer);
      next.grant(); // the slot passes straight on: `active` is unchanged
    } else {
      active -= 1;
    }
  }

  function acquire(): Promise<boolean> {
    if (active < max) {
      active += 1;
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const waiter: Waiter = {
        grant: () => resolve(true),
        timer: setTimeout(() => {
          const i = queue.indexOf(waiter);
          if (i >= 0) queue.splice(i, 1);
          resolve(false);
        }, waitMs),
      };
      queue.push(waiter);
    });
  }

  return {
    async run(task) {
      if (!(await acquire())) return { ok: false };
      try {
        return { ok: true, value: await task() };
      } finally {
        release();
      }
    },
  };
}

/** Shared by every request this instance serves. */
export const imageLimiter: ConcurrencyLimiter = createConcurrencyLimiter();
