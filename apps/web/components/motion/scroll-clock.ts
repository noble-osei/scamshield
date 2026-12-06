/**
 * One clock for everything on the landing page that moves with scroll (PJA-T09).
 *
 * Before: Lenis ran on gsap.ticker, R3F on its own rAF and the poster motion on a third loop, and
 * the shield read `window.scrollY` from a 'scroll' event. Each loop saw a different scroll value
 * in the same frame, which shows as judder. Now Lenis' owner drives `frame()` from gsap.ticker,
 * right after `lenis.raf`, and every subscriber (poster motion, the 3D scene) runs inside that
 * same call and reads the value Lenis has already smoothed.
 *
 * Without Lenis (still loading, or never loaded) a plain rAF loop drives subscribers instead and
 * `readScroll()` falls back to `window.scrollY`. Plain TS: no React, gsap or three.js, so the
 * 3D chunk can import it without growing.
 */
export type ClockTick = (nowMs: number, dtSeconds: number) => void;

const subscribers = new Set<ClockTick>();
let log: ((event: string, detail?: Record<string, unknown>) => void) | null = null;

/** `?shield=debug` only: reports who drives the clock (fallback rAF, or Lenis' tick). */
export function setClockLogger(fn: typeof log): void {
  log = fn;
}
let external = false;
let raf = 0;
let last = 0;
let smoothed: number | null = null;

function run(nowMs: number) {
  const dt = last ? Math.max(0, (nowMs - last) / 1000) : 0;
  last = nowMs;
  // Copy: a subscriber may unsubscribe itself while the frame runs.
  for (const cb of [...subscribers]) cb(nowMs, dt);
}

function loop(nowMs: number) {
  raf = 0;
  if (external || subscribers.size === 0) return;
  raf = requestAnimationFrame(loop);
  run(nowMs);
}

function ensure() {
  if (external || raf || subscribers.size === 0 || typeof requestAnimationFrame === 'undefined')
    return;
  last = 0;
  raf = requestAnimationFrame(loop);
  log?.('fallback-rAF-started', { subscribers: subscribers.size });
}

/** Runs `cb` once per frame, in registration order. Returns the unsubscribe function. */
export function subscribeClock(cb: ClockTick): () => void {
  subscribers.add(cb);
  ensure();
  return () => {
    subscribers.delete(cb);
    if (subscribers.size === 0 && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
}

/**
 * Called by whoever owns the Lenis instance: from now on `frame(nowMs)` drives every subscriber
 * and the fallback loop stops. `detach` hands the clock back (Lenis destroyed).
 */
export function attachClock(): {
  frame: (nowMs: number, scroll: number) => void;
  detach: () => void;
} {
  external = true;
  log?.('attached-to-lenis', { subscribers: subscribers.size, fallbackWasRunning: raf !== 0 });
  if (raf) {
    cancelAnimationFrame(raf);
    raf = 0;
  }
  last = 0;
  return {
    frame(nowMs, scroll) {
      smoothed = scroll;
      run(nowMs);
    },
    detach() {
      log?.('detached-from-lenis');
      external = false;
      smoothed = null;
      ensure();
    },
  };
}

/** True while Lenis' tick drives the clock (debug output only). */
export const isClockAttached = (): boolean => external;

/** The scroll position for this frame: Lenis' smoothed value when attached, else the page's. */
export function readScroll(): number {
  return smoothed ?? (typeof window === 'undefined' ? 0 : window.scrollY);
}
