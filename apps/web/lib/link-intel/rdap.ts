import { isIP } from 'node:net';
import { getDomain } from 'tldts';
import { z } from 'zod';
import { createFlights } from './flights';
import snapshot from './rdap-bootstrap.json';
import type { FetchFn } from './types';

export const RDAP_TIMEOUT_MS = 1500;
export const BOOTSTRAP_URL = 'https://data.iana.org/rdap/dns.json';
export const BOOTSTRAP_REFRESH_MS = 24 * 60 * 60 * 1000;
export const AGE_CACHE_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const MAX_RDAP_BYTES = 256 * 1024;
const MAX_BOOTSTRAP_BYTES = 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

const BootstrapSchema = z.object({
  publication: z.string().optional(),
  services: z.array(z.tuple([z.array(z.string()), z.array(z.string())])),
});
type Bootstrap = z.infer<typeof BootstrapSchema>;

const RdapDomainSchema = z.object({
  events: z
    .array(z.object({ eventAction: z.string(), eventDate: z.string().optional() }))
    .optional(),
});

/** tldts' registrable domain (the name a person can buy), or undefined for IPs and bare suffixes. */
export function registrableDomain(host: string): string | undefined {
  return getDomain(host, { allowPrivateDomains: false }) ?? undefined;
}

/** Only https registry hosts on the default port, never an IP literal or a URL with credentials. */
function isSafeRdapBase(value: string): boolean {
  try {
    const url = new URL(value);
    const bare = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (url.port === '' || url.port === '443') &&
      isIP(bare) === 0 &&
      /^[a-z0-9.-]+$/i.test(bare)
    );
  } catch {
    return false;
  }
}

/** Map of top level domain to its RDAP base URL. Entries that are not safe https bases are dropped. */
function indexBootstrap(data: Bootstrap): Map<string, string> {
  const map = new Map<string, string>();
  for (const [tlds, urls] of data.services) {
    const url = urls.find(isSafeRdapBase);
    if (!url) continue;
    for (const tld of tlds) map.set(tld.toLowerCase(), url.endsWith('/') ? url : `${url}/`);
  }
  return map;
}

/** True when the server says the body is bigger than we are willing to buffer. */
function tooLarge(res: { headers: { get(name: string): string | null } }, max: number): boolean {
  const declared = Number(res.headers.get('content-length'));
  return Number.isFinite(declared) && declared > max;
}

function setBounded<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.size >= MAX_CACHE_ENTRIES && !map.has(key)) {
    const oldest = map.keys().next();
    if (!oldest.done) map.delete(oldest.value);
  }
  map.set(key, value);
}

export interface RdapClient {
  /**
   * Days since registration, or undefined whenever it can't be known. Never throws, never an error.
   * Concurrent calls for one domain share one request. Aborting `signal` stops the request once no
   * other caller still waits for it.
   */
  ageDays(domain: string, signal?: AbortSignal): Promise<number | undefined>;
  /** Test seam: resolves when a started bootstrap refresh has finished. */
  settled(): Promise<void>;
}

export function createRdapClient(deps: { fetch: FetchFn; now: () => number }): RdapClient {
  const initial = BootstrapSchema.parse(snapshot);
  let servers = indexBootstrap(initial);
  // The snapshot counts as fresh from its IANA publication date, so a cold instance refreshes on first
  // use when the committed file is more than a day old, then at most once every 24 h.
  const published = Date.parse(initial.publication ?? '');
  let refreshedAt = Number.isNaN(published) ? Number.NEGATIVE_INFINITY : published;
  let refreshing: Promise<void> | undefined;
  const ages = new Map<string, { days: number; expires: number }>();
  const inFlight = createFlights<Promise<number | undefined>>();

  function refreshIfStale(): void {
    if (refreshing || deps.now() - refreshedAt < BOOTSTRAP_REFRESH_MS) return;
    refreshedAt = deps.now(); // at most one attempt a day, success or not
    refreshing = (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), RDAP_TIMEOUT_MS);
        try {
          const res = await deps.fetch(BOOTSTRAP_URL, {
            signal: controller.signal,
            headers: { accept: 'application/json' },
            // A redirect is never followed: it would skip the address checks on the new target.
            redirect: 'manual',
          });
          if (res.status !== 200 || tooLarge(res, MAX_BOOTSTRAP_BYTES)) {
            await res.body?.cancel().catch(() => undefined);
            return;
          }
          const parsed = BootstrapSchema.safeParse(await res.json());
          if (parsed.success && parsed.data.services.length > 0)
            servers = indexBootstrap(parsed.data);
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // keep the committed snapshot (or the last good refresh)
      } finally {
        refreshing = undefined;
      }
    })();
  }

  async function query(
    domain: string,
    base: string,
    signal: AbortSignal,
  ): Promise<number | undefined> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RDAP_TIMEOUT_MS);
    const stop = () => controller.abort();
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
    try {
      const res = await deps.fetch(`${base}domain/${encodeURIComponent(domain)}`, {
        signal: controller.signal,
        headers: { accept: 'application/rdap+json, application/json' },
        // Manual: a redirect (to a literal IP or another port) is never followed, so it gives no age.
        redirect: 'manual',
      });
      if (res.status !== 200 || tooLarge(res, MAX_RDAP_BYTES)) {
        await res.body?.cancel().catch(() => undefined);
        return undefined;
      }
      const parsed = RdapDomainSchema.safeParse(await res.json());
      if (!parsed.success) return undefined;
      const registration = parsed.data.events?.find((e) => e.eventAction === 'registration');
      const when = registration?.eventDate ? Date.parse(registration.eventDate) : Number.NaN;
      if (Number.isNaN(when)) return undefined;
      return Math.max(0, Math.floor((deps.now() - when) / DAY_MS));
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
    }
  }

  return {
    async ageDays(domain, signal) {
      const key = domain.toLowerCase();
      const cached = ages.get(key);
      if (cached && cached.expires > deps.now()) return cached.days;
      refreshIfStale();
      const tld = key.slice(key.lastIndexOf('.') + 1);
      const base = servers.get(tld);
      // No RDAP server for this TLD (.gh, .io): no request, no age, no error.
      if (!base) return undefined;
      return inFlight.join(key, signal, (flightSignal) => {
        const value = query(key, base, flightSignal).then((days) => {
          if (days !== undefined)
            setBounded(ages, key, { days, expires: deps.now() + AGE_CACHE_MS });
          return days;
        });
        return { value, done: value };
      });
    },
    settled: () => refreshing ?? Promise.resolve(),
  };
}
