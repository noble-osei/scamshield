import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createReadyGate,
  initialDpr,
  motionRamp,
  nextDpr,
  normalizePointer,
  revealMode,
  startReadyDeadline,
} from './motion';

describe('createReadyGate', () => {
  it('opens after 10 consecutive frames under 20 ms, not before', () => {
    const gate = createReadyGate();
    for (let i = 0; i < 9; i++) expect(gate.push(16)).toBe(false);
    expect(gate.push(16)).toBe(true);
  });
  it('restarts the count on a slow frame', () => {
    const gate = createReadyGate();
    for (let i = 0; i < 9; i++) gate.push(16);
    expect(gate.push(45)).toBe(false); // shader compile hitch
    for (let i = 0; i < 9; i++) expect(gate.push(16)).toBe(false);
    expect(gate.push(16)).toBe(true);
  });
  it('treats exactly 20 ms as unstable and stays open once open', () => {
    const gate = createReadyGate(2, 20);
    gate.push(20);
    expect(gate.push(20)).toBe(false);
    gate.push(10);
    expect(gate.push(10)).toBe(true);
    expect(gate.push(500)).toBe(true);
  });
});

describe('motionRamp', () => {
  it('is 0 before and at the reveal, 1 after 800 ms, monotonic between', () => {
    expect(motionRamp(-50)).toBe(0);
    expect(motionRamp(0)).toBe(0);
    expect(motionRamp(400)).toBeCloseTo(0.5, 5);
    expect(motionRamp(800)).toBe(1);
    expect(motionRamp(5000)).toBe(1);
    let prev = 0;
    for (let t = 0; t <= 800; t += 50) {
      const v = motionRamp(t);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
  it('has zero slope at the start (no instant start)', () => {
    expect(motionRamp(10)).toBeLessThan(0.001);
  });
});

describe('nextDpr', () => {
  it('steps down to 1 below 55 fps', () => {
    expect(nextDpr(1.5, 54.9)).toBe(1);
    expect(nextDpr(1.5, 30)).toBe(1);
  });
  it('keeps the scale at 55 fps and above', () => {
    expect(nextDpr(1.5, 55)).toBe(1.5);
    expect(nextDpr(1.5, 60)).toBe(1.5);
  });
  it('never goes below 1 and never rises', () => {
    expect(nextDpr(1, 10)).toBe(1);
    expect(nextDpr(1, 60)).toBe(1);
  });
  it('starts at min(devicePixelRatio, 1.5)', () => {
    expect(initialDpr(2)).toBe(1.5);
    expect(initialDpr(1)).toBe(1);
    expect(initialDpr(1.25)).toBe(1.25);
    expect(initialDpr(0)).toBe(1);
  });
});

describe('normalizePointer', () => {
  const rect = { left: 100, top: 200, width: 800, height: 600 };
  it('maps the hero rect to [-1, 1] with the centre at 0', () => {
    expect(normalizePointer(500, 500, rect)).toEqual({ x: 0, y: 0 });
    expect(normalizePointer(100, 200, rect)).toEqual({ x: -1, y: -1 });
    expect(normalizePointer(900, 800, rect)).toEqual({ x: 1, y: 1 });
    expect(normalizePointer(700, 350, rect)).toEqual({ x: 0.5, y: -0.5 });
  });
  it('is relative to the rect, not the window', () => {
    // Window-normalised, x=500 of 1440 would be about -0.31; hero-normalised it is the centre.
    expect(normalizePointer(500, 500, rect)?.x).toBe(0);
  });
  it('returns null outside the rect so the shield eases back to neutral', () => {
    expect(normalizePointer(99, 500, rect)).toBeNull();
    expect(normalizePointer(500, 801, rect)).toBeNull();
    expect(normalizePointer(500, 500, { ...rect, width: 0 })).toBeNull();
  });
});

describe('revealMode', () => {
  it('overlays at the top of the page and dissolves once scrolled', () => {
    expect(revealMode(0)).toBe('overlay');
    expect(revealMode(0.02)).toBe('overlay');
    expect(revealMode(0.3)).toBe('dissolve');
  });
});

describe('startReadyDeadline (2.5 s readiness rule)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('expires after 2.5 s when the scene never becomes ready', () => {
    const onExpire = vi.fn();
    startReadyDeadline(onExpire);
    vi.advanceTimersByTime(2499);
    expect(onExpire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });
  it('does not expire once marked ready in time', () => {
    const onExpire = vi.fn();
    const d = startReadyDeadline(onExpire);
    vi.advanceTimersByTime(2000);
    d.markReady();
    vi.advanceTimersByTime(5000);
    expect(onExpire).not.toHaveBeenCalled();
  });
  it('does not expire after cancel', () => {
    const onExpire = vi.fn();
    startReadyDeadline(onExpire).cancel();
    vi.advanceTimersByTime(5000);
    expect(onExpire).not.toHaveBeenCalled();
  });
});
