import { z } from 'zod';
import pkg from '../../package.json';
import type { FetchFn } from './types';

/** Google Safe Browsing Lookup API v4. The URL goes to Google as data. It is never fetched by us. */
export const SAFE_BROWSING_ENDPOINT = 'https://safebrowsing.googleapis.com/v4/threatMatches:find';
export const SAFE_BROWSING_TIMEOUT_MS = 2000;
export const CLEAN_CACHE_MS = 5 * 60 * 1000;
export const MAX_CACHE_ENTRIES = 2000;

const THREAT_TYPES = [
  'MALWARE',
  'SOCIAL_ENGINEERING',
  'UNWANTED_SOFTWARE',
  'POTENTIALLY_HARMFUL_APPLICATION',
] as const;
export type SafeBrowsingThreat = (typeof THREAT_TYPES)[number];

/** What one lookup learned. `expiresAt` is an ISO time: when Google's cache window for the match ends. */
export type SafeBrowsingFacts =
  | { status: 'flagged'; threat: SafeBrowsingThreat; expiresAt: string }
  | { status: 'not-flagged' }
  | { status: 'unavailable' };

export interface SafeBrowsingClient {
  /**
   * One answer per URL, in order. URLs that are not cached or already being asked about go to Google
   * in a single `threatMatches:find` request. `signal` aborts the request when every caller that
   * joined it has given up.
   */
  lookupMany(urls: readonly string[], signal?: AbortSignal): Promise<SafeBrowsingFacts[]>;
  lookup(url: string, signal?: AbortSignal): Promise<SafeBrowsingFacts>;
  /** Test seam: cached entries. */
  size(): number;
}

/** One line per request to Google. Counts and a status only: never a URL, never the key. */
export interface SafeBrowsingLogLine {
  safeBrowsing: 'ok' | 'error' | 'skipped';
  httpStatus?: number;
  matchCount?: number;
}

export interface SafeBrowsingOptions {
  /** A plain fetch is right here: the host is fixed (Google), unlike a submitted link. */
  fetch: FetchFn;
  log?: (line: SafeBrowsingLogLine) => void;
  now: () => number;
  /** Read on every call, so a missing key is "unavailable" and never throws. */
  getKey: () => string | undefined;
}

const MatchSchema = z.object({
  threatType: z.string(),
  threat: z.object({ url: z.string() }).optional(),
  cacheDuration: z.string().optional(),
});
const ResponseSchema = z.object({ matches: z.array(MatchSchema).optional() });

/** "300.000s" -> 300000 ms. Anything else is undefined. */
function parseDurationMs(value: string | undefined): number | undefined {
  const m = /^(\d+(?:\.\d+)?)s$/.exec(value ?? '');
  return m ? Math.round(Number(m[1]) * 1000) : undefined;
}

const isThreat = (t: string): t is SafeBrowsingThreat =>
  (THREAT_TYPES as readonly string[]).includes(t);

/** Higher is more severe: social engineering, malware, harmful application, unwanted software. */
const SEVERITY: Record<SafeBrowsingThreat, number> = {
  SOCIAL_ENGINEERING: 4,
  MALWARE: 3,
  POTENTIALLY_HARMFUL_APPLICATION: 2,
  UNWANTED_SOFTWARE: 1,
};

/**
 * Combines the answers for the address a person was given and the one they land on. A warning on
 * either is a warning: the most severe threat, and the earliest expiry, because the warning must not
 * be shown once any of its cached answers has run out. Otherwise any failed lookup means we cannot
 * say it is clean.
 */
export function mergeFacts(all: readonly SafeBrowsingFacts[]): SafeBrowsingFacts {
  const flagged = all.filter(
    (f): f is Extract<SafeBrowsingFacts, { status: 'flagged' }> => f.status === 'flagged',
  );
  if (flagged.length > 0) {
    const worst = flagged.reduce((a, b) => (SEVERITY[b.threat] > SEVERITY[a.threat] ? b : a));
    const expiresAt = flagged
      .map((f) => f.expiresAt)
      .reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a));
    return { status: 'flagged', threat: worst.threat, expiresAt };
  }
  if (all.length === 0 || all.some((f) => f.status === 'unavailable'))
    return { status: 'unavailable' };
  return { status: 'not-flagged' };
}

interface Batch {
  controller: AbortController;
  waiters: number;
  settled: boolean;
  urls: string[];
  done: Promise<Map<string, SafeBrowsingFacts>>;
}

/**
 * Looks URLs up against Google's lists. Any trouble (no key, timeout, non 200, bad JSON, only threat
 * types we do not know) is `unavailable` and is never cached, so the next check tries again. Neither
 * a URL nor the key is ever logged or put in an error.
 */
export function createSafeBrowsingClient(options: SafeBrowsingOptions): SafeBrowsingClient {
  const { fetch, now, getKey } = options;
  const log = options.log ?? (() => {});
  // Bounded, oldest first. Expired entries are ignored on read.
  const cache = new Map<string, { facts: SafeBrowsingFacts; expires: number }>();
  const inflight = new Map<string, Batch>();

  /**
   * Keeps an answer for `ttlMs`. The cache is per server instance, which is a known limit until a
   * shared store arrives in P5. When it is full: expired entries go first, then the oldest clean
   * result. An unexpired match is never dropped, because losing it would re-query a listed URL before
   * Google allows. If everything left is an unexpired match, the new answer is simply not cached.
   */
  function remember(url: string, facts: SafeBrowsingFacts, ttlMs: number): void {
    cache.delete(url);
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const t = now();
      for (const [key, entry] of cache) if (entry.expires <= t) cache.delete(key);
    }
    if (cache.size >= MAX_CACHE_ENTRIES) {
      for (const [key, entry] of cache) {
        if (entry.facts.status !== 'flagged') {
          cache.delete(key);
          break;
        }
      }
    }
    if (cache.size >= MAX_CACHE_ENTRIES) return;
    cache.set(url, { facts, expires: now() + ttlMs });
  }

  /** One request for several URLs. Returns an answer for each. */
  async function query(
    urls: string[],
    key: string,
    signal: AbortSignal,
  ): Promise<Map<string, SafeBrowsingFacts>> {
    const out = new Map<string, SafeBrowsingFacts>();
    const unavailable = (): Map<string, SafeBrowsingFacts> => {
      for (const u of urls) out.set(u, { status: 'unavailable' });
      return out;
    };
    try {
      const res = await fetch(`${SAFE_BROWSING_ENDPOINT}?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        redirect: 'manual',
        signal,
        body: JSON.stringify({
          client: { clientId: 'scamshield', clientVersion: pkg.version },
          threatInfo: {
            threatTypes: THREAT_TYPES,
            platformTypes: ['ANY_PLATFORM'],
            threatEntryTypes: ['URL'],
            threatEntries: urls.map((url) => ({ url })),
          },
        }),
      });
      if (res.status !== 200) {
        await res.body?.cancel();
        log({ safeBrowsing: 'error', httpStatus: res.status });
        return unavailable();
      }
      const parsed = ResponseSchema.safeParse(await res.json());
      if (!parsed.success) {
        log({ safeBrowsing: 'error', httpStatus: res.status });
        return unavailable();
      }
      log({
        safeBrowsing: 'ok',
        httpStatus: res.status,
        matchCount: parsed.data.matches?.length ?? 0,
      });
      const answeredAt = now();
      for (const url of urls) {
        // Google echoes each entry's URL. A match for a URL we did not ask about is ignored.
        const all = (parsed.data.matches ?? []).filter((m) => m.threat?.url === url);
        const matches = all.filter((m) => isThreat(m.threatType));
        if (all.length === 0) {
          out.set(url, { status: 'not-flagged' });
          continue;
        }
        // Matches of a type we do not know are never treated as clean.
        if (matches.length === 0) {
          out.set(url, { status: 'unavailable' });
          continue;
        }
        const worst = matches.reduce((a, b) =>
          SEVERITY[b.threatType as SafeBrowsingThreat] >
          SEVERITY[a.threatType as SafeBrowsingThreat]
            ? b
            : a,
        );
        // The smallest window Google gave, in full: a listed URL is never asked about again before
        // Google allows it. Without a window, the clean window applies so a warning is not kept long.
        const known = matches
          .map((m) => parseDurationMs(m.cacheDuration))
          .filter((w): w is number => w !== undefined);
        const ttl = known.length ? Math.min(...known) : CLEAN_CACHE_MS;
        const facts: SafeBrowsingFacts = {
          status: 'flagged',
          threat: worst.threatType as SafeBrowsingThreat,
          expiresAt: new Date(answeredAt + ttl).toISOString(),
        };
        out.set(url, facts);
        remember(url, facts, ttl);
      }
      return out;
    } catch {
      // Timeout, abort or network failure: no status to report.
      log({ safeBrowsing: 'error' });
      return unavailable();
    }
  }

  function startBatch(urls: string[], key: string): Batch {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SAFE_BROWSING_TIMEOUT_MS);
    const batch: Batch = {
      controller,
      waiters: 0,
      settled: false,
      urls,
      done: query(urls, key, controller.signal)
        .then((answers) => {
          // A clean answer is cached briefly. A failure never is.
          for (const [url, facts] of answers) {
            if (facts.status === 'not-flagged') remember(url, facts, CLEAN_CACHE_MS);
          }
          return answers;
        })
        .finally(() => {
          batch.settled = true;
          clearTimeout(timer);
          for (const u of urls) if (inflight.get(u) === batch) inflight.delete(u);
        }),
    };
    for (const u of urls) inflight.set(u, batch);
    return batch;
  }

  const client: SafeBrowsingClient = {
    size: () => cache.size,
    async lookupMany(urls, signal) {
      const key = getKey()?.trim();
      if (!key) {
        log({ safeBrowsing: 'skipped' });
        return urls.map(() => ({ status: 'unavailable' as const }));
      }
      const joined = new Set<Batch>();
      const fresh: string[] = [];
      for (const url of urls) {
        const hit = cache.get(url);
        if (hit && hit.expires > now()) continue;
        const running = inflight.get(url);
        if (running && !running.controller.signal.aborted) joined.add(running);
        else if (!fresh.includes(url)) fresh.push(url);
      }
      if (fresh.length > 0) joined.add(startBatch(fresh, key));
      // This caller waits on every batch it joined. The request stops when no waiter is left.
      for (const b of joined) b.waiters += 1;
      const release = () => {
        for (const b of joined) {
          b.waiters -= 1;
          if (b.waiters === 0 && !b.settled) {
            for (const u of b.urls) if (inflight.get(u) === b) inflight.delete(u);
            b.controller.abort();
          }
        }
      };
      if (signal) {
        if (signal.aborted) release();
        else signal.addEventListener('abort', release, { once: true });
      }
      const answers = new Map<string, SafeBrowsingFacts>();
      for (const b of joined) for (const [u, f] of await b.done) answers.set(u, f);
      return urls.map((url) => {
        const hit = cache.get(url);
        if (hit && hit.expires > now()) return hit.facts;
        return answers.get(url) ?? { status: 'unavailable' as const };
      });
    },
    async lookup(url, signal) {
      return (await client.lookupMany([url], signal))[0] ?? { status: 'unavailable' };
    },
  };
  return client;
}
