import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Clock } from 'three';
import { MAX_MOTION_STEP_S, stepDprWindow } from './motion';

/**
 * R3F (frameloop="never") computes each frame's delta like this (events-*.esm.js `update`):
 *   let delta = clock.getDelta();
 *   delta = timestamp - clock.elapsedTime; clock.elapsedTime = timestamp;
 * and `setFrameloop('never')` stops the clock and zeroes elapsedTime. Mirrored here so the
 * interplay with three's Clock.autoStart is pinned down.
 */
function r3fNeverModeDelta(clock: Clock, timestamp: number): number {
  clock.getDelta();
  const delta = timestamp - clock.elapsedTime;
  clock.elapsedTime = timestamp;
  return delta;
}

function neverClock(): Clock {
  const clock = new Clock();
  clock.stop(); // what R3F's setFrameloop('never') does; three's stop() also turns autoStart off
  clock.elapsedTime = 0;
  return clock;
}

describe('scene frame time under frameloop="never"', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['performance'] }));
  afterEach(() => vi.useRealTimers());

  /** Drives advance() with a timestamp that grows by `gapS` every `gapS` of real time. */
  function run(clock: Clock, gaps: number[]): number[] {
    let t = 0;
    return gaps.map((gap) => {
      vi.advanceTimersByTime(gap * 1000);
      t += gap;
      return r3fNeverModeDelta(clock, t);
    });
  }

  it('after R3F stops the clock (frameloop never) every frame gets its true gap', () => {
    const deltas = run(neverClock(), Array(30).fill(1 / 60));
    for (const d of deltas) expect(d).toBeCloseTo(1 / 60, 6);
  });

  it('a 200 ms stall reaches the scene (and so the governor) as 200 ms, not capped', () => {
    const deltas = run(neverClock(), [1 / 60, 1 / 60, 0.2, 1 / 60]);
    expect(deltas[2]).toBeCloseTo(0.2, 6);
    expect(deltas[2]).toBeGreaterThan(MAX_MOTION_STEP_S);
  });
});

describe('stepDprWindow', () => {
  it('counts a 200 ms stall as 200 ms', () => {
    const win = { frames: 0, ms: 0 };
    expect(stepDprWindow(win, 0.2)).toBeNull();
    expect(win).toEqual({ frames: 1, ms: 200 });
  });

  it('restarts the window after a gap over 250 ms', () => {
    const win = { frames: 10, ms: 400 };
    expect(stepDprWindow(win, 0.3)).toBeNull();
    expect(win).toEqual({ frames: 0, ms: 0 });
  });

  it('reports the real average once a window is full, so stalls pull fps down', () => {
    const win = { frames: 0, ms: 0 };
    let fps: number | null = null;
    // 1 s of 200 ms stalls = 5 fps. Capped at 100 ms they would have looked like 10 fps.
    for (let i = 0; i < 5; i++) fps = stepDprWindow(win, 0.2);
    expect(fps).toBeCloseTo(5, 6);
  });

  it('reports 60 fps for smooth frames', () => {
    const win = { frames: 0, ms: 0 };
    let fps: number | null = null;
    for (let i = 0; i < 61; i++) fps = stepDprWindow(win, 1 / 60) ?? fps;
    expect(fps).toBeCloseTo(60, 0);
  });
});
