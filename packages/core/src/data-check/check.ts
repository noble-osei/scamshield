import { isBlockedHost } from './blocked';

export type LinkStatus = 'ok' | 'dead' | 'unreachable';

export interface LinkOutcome {
  status: LinkStatus;
  /** Final HTTP status code, or the error code/name (`TimeoutError`, `ECONNRESET`, …). */
  detail: string;
}

/** The slice of `fetch` the checker uses, so tests inject a fake. */
export interface FetchResponse {
  status: number;
  headers: { get(name: string): string | null };
  body?: { cancel(): Promise<void> | void } | null;
}
export type FetchLike = (
  url: string,
  init: {
    method: 'HEAD' | 'GET';
    headers: Record<string, string>;
    redirect: 'manual';
    signal: AbortSignal;
  },
) => Promise<FetchResponse>;

export interface CheckDeps {
  fetch: FetchLike;
  /** Injected clock: the retry delays go through it. */
  sleep: (ms: number) => Promise<void>;
  /** `dns.promises.resolveAny`-like: resolves if the host has any record, rejects with `{ code }`. */
  resolve: (host: string) => Promise<unknown>;
}

export const USER_AGENT = 'ScamShield-link-check/1.0';
export const REQUEST_TIMEOUT_MS = 10_000;
export const MAX_REDIRECTS = 5;
export const RETRY_DELAYS_MS = [5_000, 15_000] as const;
export const CONTROL_HOST = 'example.com';
const HEAD_FALLBACK_STATUSES = new Set([405, 403, 501]);

const errorCode = (err: unknown): string => {
  if (typeof err === 'object' && err !== null) {
    const cause = (err as { cause?: { code?: unknown } }).cause;
    if (typeof cause?.code === 'string') return cause.code;
    const own = (err as { code?: unknown }).code;
    if (typeof own === 'string') return own;
    const name = (err as { name?: unknown }).name;
    if (typeof name === 'string') return name;
  }
  return 'error';
};

/**
 * A failed lookup alone is not proof (Node reports ENOTFOUND for other lookup failures too). The
 * host is missing only if resolving it rejects with ENOTFOUND (NXDOMAIN) while the control host resolves.
 */
export async function confirmHostMissing(
  host: string,
  resolve: CheckDeps['resolve'],
): Promise<boolean> {
  try {
    await resolve(host);
    return false;
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code !== 'ENOTFOUND') return false;
  }
  try {
    await resolve(CONTROL_HOST);
    return true;
  } catch {
    return false;
  }
}

/** One request; the body is cancelled as soon as the status arrives, never read. */
async function request(
  url: string,
  deps: CheckDeps,
  method: 'HEAD' | 'GET',
): Promise<FetchResponse> {
  const res = await deps.fetch(url, {
    method,
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  try {
    await res.body?.cancel();
  } catch {
    // The status is all we need.
  }
  return res;
}

/** HEAD, and one GET if the server refuses HEAD (405, 403, 501). */
async function fetchStatus(url: string, deps: CheckDeps): Promise<FetchResponse> {
  const head = await request(url, deps, 'HEAD');
  return HEAD_FALLBACK_STATUSES.has(head.status) ? request(url, deps, 'GET') : head;
}

/** One attempt: follows redirects by hand (at most 5 hops) and classifies the final response. */
export async function attemptOnce(startUrl: string, deps: CheckDeps): Promise<LinkOutcome> {
  let url = startUrl;
  for (let redirects = 0; ; redirects += 1) {
    let res: FetchResponse;
    try {
      res = await fetchStatus(url, deps);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'ENOTFOUND' && (await confirmHostMissing(new URL(url).hostname, deps.resolve)))
        return { status: 'dead', detail: 'ENOTFOUND' };
      return { status: 'unreachable', detail: code };
    }
    const { status } = res;
    if (status >= 200 && status < 300) return { status: 'ok', detail: String(status) };
    if (status >= 300 && status < 400) {
      const location = res.headers.get('location');
      if (!location) return { status: 'unreachable', detail: String(status) };
      if (redirects >= MAX_REDIRECTS) return { status: 'dead', detail: 'too-many-redirects' };
      let next: URL;
      try {
        next = new URL(location, url);
      } catch {
        return { status: 'unreachable', detail: 'bad-redirect' };
      }
      // Redirects can lead anywhere: only public web targets are followed.
      if ((next.protocol !== 'http:' && next.protocol !== 'https:') || isBlockedHost(next.hostname))
        return { status: 'unreachable', detail: 'blocked-redirect' };
      url = next.href;
      continue;
    }
    if (status === 404 || status === 410) return { status: 'dead', detail: String(status) };
    return { status: 'unreachable', detail: String(status) };
  }
}

const RANK: Record<LinkStatus, number> = { ok: 2, unreachable: 1, dead: 0 };

/**
 * Flakiness guard: a first `dead` or `unreachable` is retried 5 s and then 15 s later. Dead only if
 * every attempt said dead; otherwise the best result wins (ok over unreachable over dead).
 */
export async function checkUrl(url: string, deps: CheckDeps): Promise<LinkOutcome> {
  let best: LinkOutcome | undefined;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt > 0) await deps.sleep(RETRY_DELAYS_MS[attempt - 1]!);
    let outcome: LinkOutcome;
    try {
      outcome = await attemptOnce(url, deps);
    } catch (err) {
      outcome = { status: 'unreachable', detail: errorCode(err) };
    }
    if (outcome.status === 'ok') return outcome;
    if (best === undefined || RANK[outcome.status] >= RANK[best.status]) best = outcome;
  }
  return best!;
}

/** Runs `work` over the items with at most `limit` at once overall and one at a time per host. */
export async function runPool<T, R>(
  items: readonly T[],
  hostOf: (item: T) => string,
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const pending = items.map((item, index) => ({ item, index, host: hostOf(item) }));
  const busyHosts = new Set<string>();
  let active = 0;
  return new Promise<R[]>((resolve, reject) => {
    const pump = (): void => {
      while (active < limit) {
        const next = pending.findIndex((p) => !busyHosts.has(p.host));
        if (next < 0) break;
        const [job] = pending.splice(next, 1);
        busyHosts.add(job!.host);
        active += 1;
        work(job!.item).then(
          (r) => {
            results[job!.index] = r;
            busyHosts.delete(job!.host);
            active -= 1;
            pump();
          },
          (err: unknown) => reject(err),
        );
      }
      if (pending.length === 0 && active === 0) resolve(results);
    };
    pump();
  });
}
