import { describe, expect, it } from 'vitest';
import { createFlights } from './flights';

function work() {
  let finish: () => void = () => {};
  const done = new Promise<void>((r) => (finish = r));
  let signal!: AbortSignal;
  return {
    done,
    finish,
    get signal() {
      return signal;
    },
    set: (s: AbortSignal) => (signal = s),
  };
}

describe('createFlights', () => {
  it('starts one piece of work for concurrent callers of a key', () => {
    const flights = createFlights<number>();
    let starts = 0;
    const start = () => {
      starts++;
      return { value: starts, done: new Promise(() => {}) };
    };
    expect(flights.join('k', undefined, start)).toBe(1);
    expect(flights.join('k', undefined, start)).toBe(1);
    expect(flights.join('other', undefined, start)).toBe(2);
    expect(starts).toBe(2);
  });

  it('removes the flight once it settles, so the next caller starts fresh', async () => {
    const flights = createFlights<string>();
    const w = work();
    flights.join('k', undefined, () => ({ value: 'a', done: w.done }));
    expect(flights.size()).toBe(1);
    w.finish();
    await w.done;
    await Promise.resolve();
    expect(flights.size()).toBe(0);
    expect(flights.join('k', undefined, () => ({ value: 'b', done: new Promise(() => {}) }))).toBe(
      'b',
    );
  });

  it('removes a flight whose work rejects', async () => {
    const flights = createFlights<string>();
    flights.join('k', undefined, () => ({ value: 'a', done: Promise.reject(new Error('x')) }));
    await new Promise((r) => setTimeout(r, 0));
    expect(flights.size()).toBe(0);
  });

  it('aborts the work only when every caller has aborted', () => {
    const flights = createFlights<number>();
    const w = work();
    const a = new AbortController();
    const b = new AbortController();
    const start = (s: AbortSignal) => {
      w.set(s);
      return { value: 1, done: w.done };
    };
    flights.join('k', a.signal, start);
    flights.join('k', b.signal, start);
    a.abort();
    expect(w.signal.aborted).toBe(false);
    b.abort();
    expect(w.signal.aborted).toBe(true);
  });

  it('never aborts work a caller without a signal still waits on', () => {
    const flights = createFlights<number>();
    const w = work();
    const a = new AbortController();
    const start = (s: AbortSignal) => {
      w.set(s);
      return { value: 1, done: w.done };
    };
    flights.join('k', a.signal, start);
    flights.join('k', undefined, start);
    a.abort();
    expect(w.signal.aborted).toBe(false);
  });

  it('does not let a new caller join a flight whose last waiter aborted', () => {
    const flights = createFlights<number>();
    let starts = 0;
    const w = work();
    const start = (s: AbortSignal) => {
      starts++;
      w.set(s);
      return { value: starts, done: new Promise(() => {}) };
    };
    const c = new AbortController();
    flights.join('k', c.signal, start);
    c.abort();
    expect(w.signal.aborted).toBe(true);
    expect(flights.join('k', undefined, start)).toBe(2);
    expect(starts).toBe(2);
  });
});
