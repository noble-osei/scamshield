/** Below this average frame rate the 3D scene is dropped for the session. */
export const FPS_MIN = 40;
/** Ignore the first frames after the scene is ready (shader compile, texture upload). */
export const FPS_WARMUP_MS = 500;
/** Measure over this long after warm-up. */
export const FPS_WINDOW_MS = 1500;
/** Shorter samples are inconclusive and never trigger the fallback. */
const FPS_MIN_SAMPLE_MS = 1000;

export const FORCE_POSTER_KEY = 'shield-force-poster';

export type FpsSample = { frames: number; elapsedMs: number };

export function averageFps(sample: FpsSample): number {
  return sample.elapsedMs > 0 ? (sample.frames * 1000) / sample.elapsedMs : 0;
}

/** Pure decision: true when the measured average is below `minFps` over a long-enough sample. */
export function isTooSlow(sample: FpsSample, minFps: number = FPS_MIN): boolean {
  if (sample.elapsedMs < FPS_MIN_SAMPLE_MS) return false;
  return averageFps(sample) < minFps;
}

export function isShieldDebug(search: string): boolean {
  return new URLSearchParams(search).get('shield') === 'debug';
}

/** Session flag so a slow device does not retry the scene on every navigation. */
export function readForcePoster(): boolean {
  try {
    return window.sessionStorage.getItem(FORCE_POSTER_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeForcePoster(): void {
  try {
    window.sessionStorage.setItem(FORCE_POSTER_KEY, '1');
  } catch {
    // Storage blocked: the guard still unmounts for this page view.
  }
}

export type FrameMonitorOptions = {
  /** Called once with the measured average when the window completes. */
  onDone: (fps: number, slow: boolean) => void;
  /** Return false while the scene is paused (e.g. scrolled off-screen); the window restarts. */
  isActive?: () => boolean;
  warmupMs?: number;
  windowMs?: number;
  minFps?: number;
};

/**
 * Counts animation frames: warm-up, then a measurement window. A hidden tab or a paused scene
 * restarts the whole measurement, so throttled background rAF never looks like a slow device.
 * Returns a cancel function.
 */
export function monitorFrameRate(opts: FrameMonitorOptions): () => void {
  const warmupMs = opts.warmupMs ?? FPS_WARMUP_MS;
  const windowMs = opts.windowMs ?? FPS_WINDOW_MS;
  let raf = 0;
  let cancelled = false;
  let origin: number | undefined;
  let frames = 0;
  let windowStart: number | undefined;

  const reset = () => {
    origin = undefined;
    windowStart = undefined;
    frames = 0;
  };

  // rAF may not fire at all while hidden, so tick() can't be relied on to notice. Invalidate the
  // sample on any visibility change so the hidden gap never counts as slow rendering.
  const onVisibility = () => reset();
  document.addEventListener('visibilitychange', onVisibility);
  const stop = () => document.removeEventListener('visibilitychange', onVisibility);

  const tick = (now: number) => {
    if (cancelled) return;
    if (document.hidden || opts.isActive?.() === false) {
      reset();
    } else {
      origin ??= now;
      if (windowStart === undefined) {
        if (now - origin >= warmupMs) windowStart = now;
      } else {
        frames += 1;
        const elapsedMs = now - windowStart;
        if (elapsedMs >= windowMs) {
          const sample = { frames, elapsedMs };
          stop();
          opts.onDone(averageFps(sample), isTooSlow(sample, opts.minFps));
          return;
        }
      }
    }
    raf = requestAnimationFrame(tick);
  };

  raf = requestAnimationFrame(tick);
  return () => {
    cancelled = true;
    stop();
    cancelAnimationFrame(raf);
  };
}
