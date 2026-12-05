/**
 * In-flight work shared by key: concurrent callers for one key join a single piece of work instead of
 * starting their own. The work is aborted only when every caller that joined with a signal has
 * aborted, so one request hitting its deadline never cancels work another request still waits on.
 */
interface Flight<V> {
  value: V;
  controller: AbortController;
  waiters: number;
  settled: boolean;
}

export interface Flights<V> {
  /**
   * Joins the flight for `key`, starting it with `start` when none is running. `start` receives the
   * flight's own signal and returns the shared value and a promise that settles when the work ends.
   * The flight is removed once it settles.
   */
  join(
    key: string,
    signal: AbortSignal | undefined,
    start: (signal: AbortSignal) => { value: V; done: Promise<unknown> },
  ): V;
  /** Test seam: how many flights are running. */
  size(): number;
}

export function createFlights<V>(): Flights<V> {
  const running = new Map<string, Flight<V>>();

  return {
    join(key, signal, start) {
      let flight = running.get(key);
      if (!flight) {
        const controller = new AbortController();
        const started = start(controller.signal);
        const created: Flight<V> = {
          value: started.value,
          controller,
          waiters: 0,
          settled: false,
        };
        flight = created;
        running.set(key, created);
        const finish = () => {
          created.settled = true;
          if (running.get(key) === created) running.delete(key);
        };
        started.done.then(finish, finish);
      }
      const joined = flight;
      // A caller without a signal never lets go, so the work always runs to its own end.
      joined.waiters += 1;
      if (signal) {
        const release = () => {
          joined.waiters -= 1;
          if (joined.waiters === 0 && !joined.settled) {
            // Stop admitting joiners to work that is being cancelled; `finish` checks identity.
            if (running.get(key) === joined) running.delete(key);
            joined.controller.abort();
          }
        };
        if (signal.aborted) release();
        else signal.addEventListener('abort', release, { once: true });
      }
      return joined.value;
    },
    size: () => running.size,
  };
}
