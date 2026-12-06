import type { LookupFunction } from 'node:net';
import { createGuardedLookup } from './address';
import { createFlights } from './flights';
import { createRdapClient, registrableDomain } from './rdap';
import {
  createSafeBrowsingClient,
  mergeFacts,
  type SafeBrowsingFacts,
  type SafeBrowsingLogLine,
} from './safe-browsing';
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
  /** The Safe Browsing API key, injected by `index.ts`. No key means `unavailable`. */
  safeBrowsingKey?: () => string | undefined;
  /** Replaces the fetch used for Google. Defaults to `fetch`, then to `deps.fetch` in tests. */
  safeBrowsingFetch?: FetchFn;
  /** Where Safe Browsing request lines go. Counts and statuses only. */
  safeBrowsingLog?: (line: SafeBrowsingLogLine) => void;
}

interface PerLink {
  input: string;
  chain: ChainState;
  ageDays?: number;
  /** Answers so far for the address submitted and the one it lands on. Filled in as they arrive. */
  safeBrowsing: (SafeBrowsingFacts | undefined)[];
  /** True once the redirect chain ended cleanly, so where the link lands is known. */
  chainKnown?: boolean;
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
  // Google is a fixed host, so it uses a plain fetch, not the guarded one made for submitted links.
  const safeBrowsing = createSafeBrowsingClient({
    fetch: deps.safeBrowsingFetch ?? deps.fetch ?? ((url, init) => fetch(url, init)),
    now,
    getKey: deps.safeBrowsingKey ?? (() => undefined),
    log:
      deps.safeBrowsingLog ??
      ((line) => console.log(JSON.stringify({ route: 'link-intel', ...line }))),
  });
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

  /**
   * Final addresses go to Safe Browsing in one request once every link's redirect chain has ended, so a
   * check costs at most two calls: the submitted addresses at the start, the final ones here.
   */
  function createFinalsGate(count: number, signal: AbortSignal) {
    const urls = new Set<string>();
    let reported = 0;
    let settle: (answers: Map<string, SafeBrowsingFacts>) => void = () => {};
    const answers = new Promise<Map<string, SafeBrowsingFacts>>((resolve) => (settle = resolve));
    return {
      report(finalUrl: string | undefined): void {
        if (finalUrl) urls.add(finalUrl);
        reported += 1;
        if (reported < count) return;
        const list = [...urls];
        if (list.length === 0) return settle(new Map());
        void safeBrowsing
          .lookupMany(list, signal)
          .then((facts) => settle(new Map(list.map((u, i) => [u, facts[i]!]))));
      },
      async answer(url: string): Promise<SafeBrowsingFacts> {
        return (await answers).get(url) ?? { status: 'unavailable' };
      },
    };
  }
  type FinalsGate = ReturnType<typeof createFinalsGate>;

  async function inspectOne(link: PerLink, signal: AbortSignal, gate: FinalsGate): Promise<void> {
    let reported = false;
    const report = (url: string | undefined) => {
      if (reported) return;
      reported = true;
      gate.report(url);
    };
    try {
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
      // Where the link lands is known only when the chain ended cleanly: a refused target, a hop cap or
      // an unusable Location all leave it unknown, so a clean submitted address cannot make the link clean.
      link.chainKnown = !link.chain.failed && !link.chain.unresolved && !link.chain.refused;

      // The landing address is checked at Google, except a refused target: nothing is sent to or about
      // it (it is kept as evidence only). Its check counts as unavailable via `chainKnown`.
      const finalUrl = link.chain.finalUrl;
      const landing =
        finalUrl && finalUrl !== link.input && !link.chain.refused ? finalUrl : undefined;
      report(landing);
      let finalSafe: Promise<void> = Promise.resolve();
      if (landing) {
        link.safeBrowsing.length = 2; // slot 1 stays empty (so "unavailable") until Google answers
        finalSafe = gate.answer(landing).then((f) => {
          link.safeBrowsing[1] = f;
        });
      }

      async function lookUpAge(): Promise<void> {
        if (!finalUrl) {
          link.ageDays = await inputAge;
          return;
        }
        // A refused redirect keeps finalUrl as evidence, but nothing is looked up about that host.
        if (link.chain.refused) return;
        // The age of the page a person lands on, not of the shortener or an earlier hop. A final host
        // that is an IP address or has no registrable domain (localhost, a bare suffix) has no age.
        const finalDomain = registrableDomain(hostOf(finalUrl) ?? '');
        if (!finalDomain) return;
        link.ageDays =
          finalDomain === inputDomain ? await inputAge : await rdap.ageDays(finalDomain, signal);
      }
      await Promise.all([lookUpAge(), finalSafe]);
    } finally {
      // Whatever happened, the final batch must not wait for this link.
      report(undefined);
    }
  }

  return {
    async inspect(urls) {
      const links: PerLink[] = urls
        .slice(0, MAX_URLS)
        .map((input) => ({ input, chain: { hops: 0 }, safeBrowsing: [] }));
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
      // All submitted addresses go to Safe Browsing in one request at the start, in parallel with the
      // redirect chains. The URLs go to Google as data only.
      const inputsSafe = safeBrowsing
        .lookupMany(
          unique.map((l) => l.input),
          requestController.signal,
        )
        .then((facts) => unique.forEach((l, i) => (l.safeBrowsing[0] = facts[i])));
      const gate = createFinalsGate(unique.length, requestController.signal);
      try {
        // All links run in parallel. Whatever is known at the deadline is returned.
        await Promise.race([
          Promise.allSettled([
            inputsSafe,
            ...unique.map((l) => inspectOne(l, requestController.signal, gate)),
          ]).then(() => undefined),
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
        // A lookup still running at the deadline leaves a hole: that is "unavailable", never "clean".
        // So is a chain that did not finish: where the link lands is then unknown.
        const answers = Array.from(l.safeBrowsing, (f) => f ?? { status: 'unavailable' as const });
        if (!l.chainKnown) answers.push({ status: 'unavailable' });
        const sb = mergeFacts(answers);
        return {
          input: l.input,
          ...(l.chain.finalUrl ? { finalUrl: l.chain.finalUrl } : {}),
          hops: l.chain.hops,
          ...(l.ageDays !== undefined ? { domainAgeDays: l.ageDays } : {}),
          safeBrowsing: sb.status,
          ...(sb.status === 'flagged'
            ? { safeBrowsingThreat: sb.threat, safeBrowsingExpiresAt: sb.expiresAt }
            : {}),
        };
      });
    },
  };
}
