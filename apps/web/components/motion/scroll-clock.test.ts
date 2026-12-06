import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachClock, readScroll, subscribeClock } from './scroll-clock';

let frames: ((t: number) => void)[] = [];
beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames = [];
  });
  vi.stubGlobal('window', { scrollY: 0 });
});
afterEach(() => vi.unstubAllGlobals());

const step = (t: number) => {
  const cbs = frames;
  frames = [];
  cbs.forEach((cb) => cb(t));
};

describe('scroll clock', () => {
  it('drives subscribers from rAF in registration order when Lenis is absent', () => {
    const order: string[] = [];
    const a = subscribeClock(() => order.push('poster'));
    const b = subscribeClock(() => order.push('scene'));
    step(1000);
    expect(order).toEqual(['poster', 'scene']);
    a();
    b();
    expect(frames).toHaveLength(0);
  });

  it('passes the frame time in seconds, 0 on the first frame', () => {
    const dts: number[] = [];
    const off = subscribeClock((_, dt) => dts.push(dt));
    step(1000);
    step(1016);
    expect(dts[0]).toBe(0);
    expect(dts[1]).toBeCloseTo(0.016);
    off();
  });

  it('falls back to window.scrollY without Lenis', () => {
    (window as unknown as { scrollY: number }).scrollY = 120;
    expect(readScroll()).toBe(120);
  });

  it('with Lenis attached, one frame call runs every subscriber and they all see the same scroll', () => {
    const seen: number[] = [];
    const offA = subscribeClock(() => seen.push(readScroll()));
    const offB = subscribeClock(() => seen.push(readScroll()));
    const clock = attachClock();
    expect(frames).toHaveLength(0); // the rAF fallback stopped
    (window as unknown as { scrollY: number }).scrollY = 50; // stale DOM value must be ignored
    clock.frame(2000, 321.5);
    expect(seen).toEqual([321.5, 321.5]);
    clock.detach();
    expect(readScroll()).toBe(50);
    expect(frames).toHaveLength(1); // fallback resumes
    offA();
    offB();
  });

  it('lets a subscriber unsubscribe during a frame', () => {
    const calls: string[] = [];
    let offA = () => {};
    offA = subscribeClock(() => {
      calls.push('a');
      offA();
    });
    const offB = subscribeClock(() => calls.push('b'));
    step(1000);
    step(1016);
    expect(calls).toEqual(['a', 'b', 'b']);
    offB();
  });
});
