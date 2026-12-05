import type { LookupFunction } from 'node:net';
import { createGuardedLookup } from './address';
import { createFlights } from './flights';
import { createRdapClient, registrableDomain } from './rdap';
import { CHAIN_BUDGET_MS, resolveChain, type ChainState } from './resolver';
import { createSafeFetch } from './safe-fetch';
import type { FetchFn, LinkIntelClient, LinkNetworkInfo } from './types';

/** `inspect` resolves within this budget whatever the network does (spec _root/0001 AC-11). */
export const INSPECT_BUDGET_MS = 3500;
export const CHAIN_CACHE_MS = 10 * 60 * 1000;
const MAX_URLS = 5;
const MAX_CACHE_ENTRIES = 500;

export interface LinkIntelDeps {
  /** Replaces the real network fetch. Tests inject a fake so no real network runs. */
  fetch?: FetchFn;
  /** Replaces DNS. It is still wrapped by the public address check when the real fetch is used. */
  lookup?: Parameters<typeof createGuardedLookup>[0];
  now?: () => number;
}

interface PerLink {
  input: string;
  chain: ChainState;
  ageDays?: number;
}

function hostOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

/**
 * The network half of link intel: where a link really leads (manual redirects, never a body) and how
 * old its domain is (RDAP). Core merges these facts with its own offline domain checks.
 */
export function createLinkIntelClient(deps: LinkIntelDeps = {}): LinkIntelClient {
  const now = deps.now ?? (() => Date.now());
  const guarded: LookupFunction | undefined = deps.fetch
    ? undefined
    : createGuardedLookup(deps.lookup);
  // One safe fetch serves redirects, RDAP and the bootstrap refresh, so every connection gets the same
  // connect time checks. RDAP and the bootstrap use manual redirects and never follow one.
  const fetchFn: FetchFn = deps.fetch ?? createSafeFetch({ lookup: guarded });
  const rdap = createRdapClient({ fetch: fetchFn, now });
  // Bounded, evicts oldest first (insertion order); expired entries are ignored on read.
  const chains = new Map<string, { chain: ChainState; expires: number }>();

  function cacheChain(input: string, chain: ChainState): void {
    if (chains.size >= MAX_CACHE_ENTRIES && !chains.has(input)) {
      const oldest = chains.keys().next();
      if (!oldest.done) chains.delete(oldest.value);
    }
    chains.set(input, { chain: { ...chain }, expires: now() + CHAIN_CACHE_MS });
  }

  // Concurrent cache misses for one URL share one chain. Its state is filled in as hops resolve, so
  // every sharer sees partial facts if the deadline arrives first.
  const chainFlights = createFlights<{ state: ChainState; done: Promise<void> }>();

  function joinChain(input: string, signal: AbortSignal) {
    return chainFlights.join(input, signal, (flightSignal) => {
      const state: ChainState = { hops: 0 };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CHAIN_BUDGET_MS);
      const stop = () => controller.abort();
      if (flightSignal.aborted) stop();
      else flightSignal.addEventListener('abort', stop, { once: true });
      const done = resolveChain(input, { fetch: fetchFn, signal: controller.signal, state })
        .then(() => {
          // A chain that ended on a thrown request may be a blip: only definite answers are cached.
          if (!controller.signal.aborted && !state.failed) cacheChain(input, state);
        })
        .finally(() => {
          clearTimeout(timer);
          flightSignal.removeEventListener('abort', stop);
        });
      return { value: { state, done }, done };
    });
  }

  async function inspectOne(link: PerLink, signal: AbortSignal): Promise<void> {
    const inputDomain = registrableDomain(hostOf(link.input) ?? '');
    // RDAP for the input domain starts at once, in parallel with the redirect chain.
    const inputAge = inputDomain ? rdap.ageDays(inputDomain, signal) : Promise.resolve(undefined);

    const cached = chains.get(link.input);
    if (cached && cached.expires > now()) {
      Object.assign(link.chain, cached.chain);
    } else {
      // `link.chain` becomes the shared chain's live state, so partial facts survive the deadline.
      const shared = joinChain(link.input, signal);
      link.chain = shared.state;
      await shared.done;
    }

    if (!link.chain.finalUrl) {
      link.ageDays = await inputAge;
      return;
    }
    // A refused redirect keeps finalUrl as evidence, but nothing is looked up about that host.
    if (link.chain.refused) return;
    // The age of the page a person lands on, not of the shortener or an earlier hop. A final host
    // that is an IP address or has no registrable domain (localhost, a bare suffix) has no age.
    const finalDomain = registrableDomain(hostOf(link.chain.finalUrl) ?? '');
    if (!finalDomain) return;
    link.ageDays =
      finalDomain === inputDomain ? await inputAge : await rdap.ageDays(finalDomain, signal);
  }

  return {
    async inspect(urls) {
      const links: PerLink[] = urls
        .slice(0, MAX_URLS)
        .map((input) => ({ input, chain: { hops: 0 } }));
      // The same link twice in one call is looked up once.
      const unique = [...new Map(links.map((l) => [l.input, l])).values()];
      // Request-owned work (chains, RDAP) is aborted at the deadline, so nothing outlives the response.
      const requestController = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          requestController.abort();
          resolve();
        }, INSPECT_BUDGET_MS);
      });
      try {
        // All links run in parallel. Whatever is known at the deadline is returned.
        await Promise.race([
          Promise.allSettled(unique.map((l) => inspectOne(l, requestController.signal))).then(
            () => undefined,
          ),
          deadline,
        ]);
      } finally {
        clearTimeout(timer);
        // Release this inspection's waiters on every exit (an early return can leave a lookup pending).
        // Shared flights only abort when no other inspection still waits on them.
        requestController.abort();
      }
      return links.map((first): LinkNetworkInfo => {
        const l = unique.find((u) => u.input === first.input) ?? first;
        return {
          input: l.input,
          ...(l.chain.finalUrl ? { finalUrl: l.chain.finalUrl } : {}),
          hops: l.chain.hops,
          ...(l.ageDays !== undefined ? { domainAgeDays: l.ageDays } : {}),
          safeBrowsing: 'unavailable',
        };
      });
    },
  };
}
