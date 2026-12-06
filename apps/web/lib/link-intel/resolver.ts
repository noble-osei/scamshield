import { BlockedAddressError, isPublicAddress } from './address';
import type { FetchFn, FetchResult } from './types';

export const USER_AGENT = 'ScamShieldLinkCheck/1.0';
export const MAX_HOPS = 5;
/** Budget for one whole redirect chain (AGENTS.md: 3 s). */
export const CHAIN_BUDGET_MS = 3000;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HEAD_NOT_SUPPORTED = new Set([405, 501]);

/** What the chain has established so far. Updated as hops resolve, so a timeout keeps partial facts. */
export interface ChainState {
  /**
   * The last URL learned from a `Location` header (http or https only), whether or not that target
   * answers. A URL we were told about is a fact; we still never connect where AC-9 forbids.
   */
  finalUrl?: string;
  /** `Location` headers received, at most `MAX_HOPS`. */
  hops: number;
  /** True when a request threw (timeout, DNS, network). Such a chain may be a blip, so it is not cached. */
  failed?: boolean;
  /**
   * True when a redirect was received but its destination could not be learned: the hop cap stopped
   * the chain, or the `Location` was missing, unparsable or not a web link. Where the link really
   * lands is then unknown, so nothing may report it as clean.
   */
  unresolved?: boolean;
  /**
   * True when the last target was refused under AC-9 (private address, odd port, credentials, or a
   * name that resolved to a non public address). `finalUrl` stays as evidence, but nothing is sent to
   * or about that host, RDAP included.
   */
  refused?: boolean;
}

/** True when a request failed because the connect time guard refused the address. */
function isBlocked(error: unknown): boolean {
  // undici wraps the connect error as the `cause` of a generic fetch failure.
  for (let e: unknown = error, depth = 0; e && depth < 4; depth++) {
    if (e instanceof BlockedAddressError) return true;
    e = e instanceof Error ? e.cause : undefined;
  }
  return false;
}

/**
 * Whether we may even try to connect to this URL: http(s) only, no credentials, ports 80 and 443
 * only, and a literal IP host must already be public. Hostnames are checked again at connect time.
 */
export function isFetchableUrl(url: URL): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.port !== '' && url.port !== '80' && url.port !== '443') return false;
  const host = url.hostname;
  if (!host) return false;
  const bare = host.startsWith('[') ? host.slice(1, -1) : host;
  // IP literals. This relies on WHATWG URL having normalised odd forms already (2130706433 and 0x7f.1
  // both arrive here as 127.0.0.1).
  if (/^[\d.]+$/.test(bare) || bare.includes(':')) return isPublicAddress(bare);
  // Names that only ever mean this machine. Other names are checked at connect time.
  const name = bare.replace(/\.$/, '').toLowerCase();
  if (name === 'localhost' || name.endsWith('.localhost')) return false;
  return true;
}

async function requestHop(
  fetchFn: FetchFn,
  url: string,
  signal: AbortSignal,
): Promise<FetchResult | { error: unknown }> {
  const base = {
    redirect: 'manual' as const,
    // No cookies, no auth headers: a fixed user agent only.
    headers: { 'user-agent': USER_AGENT },
    signal,
  };
  try {
    let res = await fetchFn(url, { ...base, method: 'HEAD' });
    if (HEAD_NOT_SUPPORTED.has(res.status)) {
      await res.body?.cancel();
      res = await fetchFn(url, { ...base, method: 'GET' });
    }
    // Headers are all we ever want. The body is cancelled unread, never parsed or stored.
    await res.body?.cancel().catch(() => undefined);
    return res;
  } catch (error) {
    // Timeout, blocked address, DNS or network failure: the chain stops with what it has.
    return { error };
  }
}

/**
 * Follows redirects by hand: HEAD first, GET on 405 or 501, at most `MAX_HOPS` hops, never reading a
 * body. Writes into `state` as it goes. Never throws.
 */
export async function resolveChain(
  input: string,
  options: { fetch: FetchFn; signal: AbortSignal; state: ChainState },
): Promise<void> {
  const { state, signal } = options;
  let current: URL;
  try {
    current = new URL(input);
  } catch {
    return;
  }
  for (let hop = 0; ; hop++) {
    // A target we may not connect to (private address, odd port, credentials) is still recorded as
    // the place the link leads, but the chain stops there and nothing is fetched.
    if (!isFetchableUrl(current)) {
      state.refused = true;
      return;
    }
    const res = await requestHop(options.fetch, current.href, signal);
    if ('error' in res) {
      if (isBlocked(res.error)) state.refused = true;
      else state.failed = true;
      return;
    }
    if (!REDIRECT_STATUSES.has(res.status)) return;
    // The cap stops a redirect whose destination is still unknown. (Exactly `MAX_HOPS` redirects ending
    // on a normal answer returns above, so it is not unresolved.)
    if (hop >= MAX_HOPS) {
      state.unresolved = true;
      return;
    }
    const location = res.headers.get('location');
    if (!location) {
      state.unresolved = true;
      return;
    }
    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      state.unresolved = true;
      return;
    }
    // Only web links are reported: a `javascript:` or `file:` target is never shown as a destination.
    if (next.protocol !== 'http:' && next.protocol !== 'https:') {
      state.unresolved = true;
      return;
    }
    state.hops = hop + 1;
    state.finalUrl = next.href;
    current = next;
  }
}
