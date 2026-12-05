import { isPublicAddress } from './address';
import type { FetchFn, FetchResult } from './types';

export const USER_AGENT = 'ScamShieldLinkCheck/1.0';
export const MAX_HOPS = 5;
/** Budget for one whole redirect chain (AGENTS.md: 3 s). */
export const CHAIN_BUDGET_MS = 3000;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HEAD_NOT_SUPPORTED = new Set([405, 501]);

/** What the chain has established so far. Updated as hops resolve, so a timeout keeps partial facts. */
export interface ChainState {
  /** Set only when at least one redirect was followed. The last URL that answered without error. */
  finalUrl?: string;
  /** Redirects followed to reach `finalUrl`. */
  hops: number;
  /** True when a request threw (timeout, DNS, network). Such a chain may be a blip, so it is not cached. */
  failed?: boolean;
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
  return true;
}

async function requestHop(
  fetchFn: FetchFn,
  url: string,
  signal: AbortSignal,
): Promise<FetchResult | undefined> {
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
  } catch {
    // Timeout, blocked address, DNS or network failure: the chain stops with what it has.
    return undefined;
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
    if (!isFetchableUrl(current)) return;
    const res = await requestHop(options.fetch, current.href, signal);
    if (!res) {
      state.failed = true;
      return;
    }
    state.hops = hop;
    if (hop > 0) state.finalUrl = current.href;
    if (!REDIRECT_STATUSES.has(res.status) || hop >= MAX_HOPS) return;
    const location = res.headers.get('location');
    if (!location) return;
    try {
      current = new URL(location, current);
    } catch {
      return;
    }
  }
}
