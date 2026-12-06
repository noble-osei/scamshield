import { z } from 'zod';
import { createFlights } from './flights';
import type { FetchFn } from './types';

/** Google Safe Browsing Lookup API v4. The URL goes to Google as data. It is never fetched by us. */
export const SAFE_BROWSING_ENDPOINT = 'https://safebrowsing.googleapis.com/v4/threatMatches:find';
export const SAFE_BROWSING_TIMEOUT_MS = 2000;
/** A match is kept for the `cacheDuration` Google sends, but never longer than this (their terms). */
export const MATCH_CACHE_MAX_MS = 30 * 60 * 1000;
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
  lookup(url: string, signal?: AbortSignal): Promise<SafeBrowsingFacts>;
  /** Test seam: cached entries. */
  size(): number;
}

export interface SafeBrowsingOptions {
  fetch: FetchFn;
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

/** Higher is worse, so one URL with several matches reports its most serious threat. */
const SEVERITY: Record<SafeBrowsingThreat, number> = {
  MALWARE: 3,
  SOCIAL_ENGINEERING: 3,
  UNWANTED_SOFTWARE: 2,
  POTENTIALLY_HARMFUL_APPLICATION: 1,
};

/**
 * Combines the answers for the address a person was given and the one they land on. A warning on
 * either is a warning (the more serious one wins, the input on a tie). Otherwise any failed lookup
 * means we cannot say it is clean.
 */
export function mergeFacts(all: readonly SafeBrowsingFacts[]): SafeBrowsingFacts {
  let worst: Extract<SafeBrowsingFacts, { status: 'flagged' }> | undefined;
  for (const f of all) {
    if (f.status === 'flagged' && (!worst || SEVERITY[f.threat] > SEVERITY[worst.threat]))
      worst = f;
  }
  if (worst) return worst;
  if (all.length === 0 || all.some((f) => f.status === 'unavailable'))
    return { status: 'unavailable' };
  return { status: 'not-flagged' };
}

/**
 * Looks one URL up against Google's lists. Any trouble (no key, timeout, non 200, bad JSON, an
 * unknown threat type with no known one beside it) is `unavailable` and is never cached, so the next
 * check tries again. Neither the URL nor the key is ever logged or put in an error.
 */
export function createSafeBrowsingClient(options: SafeBrowsingOptions): SafeBrowsingClient {
  const { fetch, now, getKey } = options;
  // Bounded, oldest first. Expired entries are ignored on read.
  const cache = new Map<string, { facts: SafeBrowsingFacts; expires: number }>();
  const flights = createFlights<Promise<SafeBrowsingFacts>>();

  function remember(url: string, facts: SafeBrowsingFacts, ttlMs: number): void {
    if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(url)) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(url, { facts, expires: now() + ttlMs });
  }

  async function query(url: string, key: string, signal: AbortSignal): Promise<SafeBrowsingFacts> {
    try {
      const res = await fetch(`${SAFE_BROWSING_ENDPOINT}?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        redirect: 'manual',
        signal,
        body: JSON.stringify({
          client: { clientId: 'scamshield', clientVersion: '1.0.0' },
          threatInfo: {
            threatTypes: THREAT_TYPES,
            platformTypes: ['ANY_PLATFORM'],
            threatEntryTypes: ['URL'],
            threatEntries: [{ url }],
          },
        }),
      });
      if (res.status !== 200) {
        await res.body?.cancel();
        return { status: 'unavailable' };
      }
      const parsed = ResponseSchema.safeParse(await res.json());
      if (!parsed.success) return { status: 'unavailable' };
      const matches = (parsed.data.matches ?? []).filter((m) => isThreat(m.threatType));
      if (matches.length === 0) {
        // `{}` is a clean answer. Matches of a type we do not know are not treated as clean.
        return (parsed.data.matches?.length ?? 0) === 0
          ? { status: 'not-flagged' }
          : { status: 'unavailable' };
      }
      const worst = matches.reduce((a, b) =>
        SEVERITY[b.threatType as SafeBrowsingThreat] > SEVERITY[a.threatType as SafeBrowsingThreat]
          ? b
          : a,
      );
      // The shortest window Google gave for this URL, capped at 30 minutes. No window: the cap is not
      // assumed, the clean window is used so a stale warning is not kept long.
      const windows = matches.map((m) => parseDurationMs(m.cacheDuration));
      const known = windows.filter((w): w is number => w !== undefined);
      const ttl = Math.min(known.length ? Math.min(...known) : CLEAN_CACHE_MS, MATCH_CACHE_MAX_MS);
      const facts: SafeBrowsingFacts = {
        status: 'flagged',
        threat: worst.threatType as SafeBrowsingThreat,
        expiresAt: new Date(now() + ttl).toISOString(),
      };
      remember(url, facts, ttl);
      return facts;
    } catch {
      return { status: 'unavailable' };
    }
  }

  return {
    size: () => cache.size,
    async lookup(url, signal) {
      const key = getKey()?.trim();
      if (!key) return { status: 'unavailable' };
      const hit = cache.get(url);
      if (hit && hit.expires > now()) return hit.facts;
      // Concurrent lookups of one URL share one request. It stops at its own 2 s cap, or when every
      // caller has given up.
      return flights.join(url, signal, (flightSignal) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), SAFE_BROWSING_TIMEOUT_MS);
        const stop = () => controller.abort();
        if (flightSignal.aborted) stop();
        else flightSignal.addEventListener('abort', stop, { once: true });
        const done = query(url, key, controller.signal)
          .then((facts) => {
            // A clean answer is cached briefly. A failure never is.
            if (facts.status === 'not-flagged') remember(url, facts, CLEAN_CACHE_MS);
            return facts;
          })
          .finally(() => {
            clearTimeout(timer);
            flightSignal.removeEventListener('abort', stop);
          });
        return { value: done, done };
      });
    },
  };
}
