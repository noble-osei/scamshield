import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  averageFps,
  FORCE_POSTER_KEY,
  isShieldDebug,
  isTooSlow,
  monitorFrameRate,
  readForcePoster,
  writeForcePoster,
} from './fps-guard';

describe('averageFps / isTooSlow', () => {
  it('computes frames per second', () => {
    expect(averageFps({ frames: 90, elapsedMs: 1500 })).toBe(60);
    expect(averageFps({ frames: 10, elapsedMs: 0 })).toBe(0);
  });

  it('flags a slow average', () => {
    expect(isTooSlow({ frames: 30, elapsedMs: 1500 })).toBe(true); // 20 fps
    expect(isTooSlow({ frames: 59, elapsedMs: 1500 })).toBe(true); // ~39.3 fps
  });

  it('keeps the scene at or above the threshold', () => {
    expect(isTooSlow({ frames: 60, elapsedMs: 1500 })).toBe(false); // 40 fps exactly
    expect(isTooSlow({ frames: 90, elapsedMs: 1500 })).toBe(false);
  });

  it('treats a too-short sample as inconclusive', () => {
    expect(isTooSlow({ frames: 2, elapsedMs: 500 })).toBe(false);
    expect(isTooSlow({ frames: 0, elapsedMs: 0 })).toBe(false);
  });

  it('honours a custom threshold', () => {
    expect(isTooSlow({ frames: 60, elapsedMs: 1500 }, 50)).toBe(true);
  });
});

describe('isShieldDebug', () => {
  it('detects ?shield=debug only', () => {
    expect(isShieldDebug('?shield=debug')).toBe(true);
    expect(isShieldDebug('?a=1&shield=debug')).toBe(true);
    expect(isShieldDebug('?shield=capture')).toBe(false);
    expect(isShieldDebug('')).toBe(false);
  });
});

describe('force-poster session flag', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('round-trips through sessionStorage', () => {
    expect(readForcePoster()).toBe(false);
    writeForcePoster();
    expect(readForcePoster()).toBe(true);
    expect(FORCE_POSTER_KEY).toBe('shield-force-poster');
  });

  it('degrades quietly when storage throws', () => {
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
      },
    });
    expect(readForcePoster()).toBe(false);
    expect(() => writeForcePoster()).not.toThrow();
  });
});

describe('monitorFrameRate', () => {
  let callbacks: Array<(t: number) => void>;
  let hidden: boolean;

  beforeEach(() => {
    callbacks = [];
    hidden = false;
    vi.stubGlobal('document', {
      get hidden() {
        return hidden;
      },
    });
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  /** Drives frames at a fixed interval until the monitor stops asking for more. */
  function run(intervalMs: number, maxFrames = 1000) {
    let t = 0;
    for (let i = 0; i < maxFrames && callbacks.length > 0; i++) {
      const cb = callbacks.shift();
      t += intervalMs;
      cb?.(t);
    }
  }

  it('reports a healthy 60 fps scene as not slow', () => {
    const onDone = vi.fn();
    monitorFrameRate({ onDone });
    run(1000 / 60);
    expect(onDone).toHaveBeenCalledTimes(1);
    const [fps, slow] = onDone.mock.calls[0] as [number, boolean];
    expect(fps).toBeGreaterThan(55);
    expect(slow).toBe(false);
  });

  it('reports a 20 fps scene as slow', () => {
    const onDone = vi.fn();
    monitorFrameRate({ onDone });
    run(50);
    const [fps, slow] = onDone.mock.calls[0] as [number, boolean];
    expect(fps).toBeLessThan(25);
    expect(slow).toBe(true);
  });

  it('restarts the measurement while the tab is hidden', () => {
    const onDone = vi.fn();
    monitorFrameRate({ onDone });
    hidden = true;
    run(1000, 10); // ten very slow hidden frames: must not count
    expect(onDone).not.toHaveBeenCalled();
    hidden = false;
    run(1000 / 60);
    expect(onDone.mock.calls[0]?.[1]).toBe(false);
  });

  it('restarts while the scene is paused (isActive false)', () => {
    const onDone = vi.fn();
    let active = false;
    monitorFrameRate({ onDone, isActive: () => active });
    run(100, 30);
    expect(onDone).not.toHaveBeenCalled();
    active = true;
    run(1000 / 60);
    expect(onDone.mock.calls[0]?.[1]).toBe(false);
  });

  it('stops when cancelled', () => {
    const onDone = vi.fn();
    const cancel = monitorFrameRate({ onDone });
    cancel();
    run(1000 / 60);
    expect(onDone).not.toHaveBeenCalled();
  });
});
