import { BlockedAddressError } from './address';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHAIN_BUDGET_MS,
  MAX_HOPS,
  USER_AGENT,
  isFetchableUrl,
  resolveChain,
  type ChainState,
} from './resolver';
import { createFakeFetch, hangUntilAborted, ok, redirect } from './test-helpers';

afterEach(() => vi.useRealTimers());

async function run(input: string, handler: Parameters<typeof createFakeFetch>[0], budget = 5000) {
  const fake = createFakeFetch(handler);
  const state: ChainState = { hops: 0 };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budget);
  await resolveChain(input, { fetch: fake.fetch, signal: controller.signal, state });
  clearTimeout(timer);
  return { ...fake, state };
}

describe('resolveChain, requests (AC-8)', () => {
  it('sends a HEAD with manual redirects, the fixed user agent and no cookies', async () => {
    const { calls, state } = await run('https://example.com/a', () => ok);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'HEAD', redirect: 'manual' });
    expect(calls[0]!.headers).toEqual({ 'user-agent': USER_AGENT });
    expect(USER_AGENT).toBe('ScamShieldLinkCheck/1.0');
    expect(Object.keys(calls[0]!.headers).map((h) => h.toLowerCase())).not.toContain('cookie');
    expect(state).toEqual({ hops: 0 });
  });

  it('follows a chain and reports the final URL and hop count', async () => {
    const { calls, state } = await run('http://short.test/x', ({ url }) =>
      url === 'http://short.test/x'
        ? redirect('https://mid.test/y', 301)
        : url === 'https://mid.test/y'
          ? redirect('/landing', 307)
          : ok,
    );
    expect(state).toEqual({ hops: 2, finalUrl: 'https://mid.test/landing' });
    expect(calls.map((c) => c.url)).toEqual([
      'http://short.test/x',
      'https://mid.test/y',
      'https://mid.test/landing',
    ]);
  });

  it('resolves a relative Location against the current URL', async () => {
    const { state } = await run('https://a.test/dir/page', ({ url }) =>
      url.endsWith('/dir/page') ? redirect('../other') : ok,
    );
    expect(state.finalUrl).toBe('https://a.test/other');
  });

  it('stops at 5 hops for a chain of 7 redirects', async () => {
    let n = 0;
    const { calls, state } = await run('https://a.test/0', () => redirect(`https://a.test/${++n}`));
    expect(MAX_HOPS).toBe(5);
    expect(state.hops).toBe(5);
    expect(state.finalUrl).toBe('https://a.test/5');
    expect(calls).toHaveLength(6);
    // The sixth redirect's destination was never learned, so the chain is unresolved.
    expect(state.unresolved).toBe(true);
  });

  it('exactly 5 redirects ending on a normal answer is a resolved chain', async () => {
    let n = 0;
    const { state } = await run('https://a.test/0', ({ url }) =>
      url === 'https://a.test/5' ? ok : redirect(`https://a.test/${++n}`),
    );
    expect(state).toEqual({ hops: 5, finalUrl: 'https://a.test/5' });
  });

  it('caps a redirect loop', async () => {
    const { calls, state } = await run('https://a.test/', () => redirect('https://a.test/'));
    expect(state.hops).toBe(5);
    expect(calls).toHaveLength(6);
  });

  it.each([405, 501])(
    'falls back to GET when HEAD answers %s, cancelling the body unread',
    async (status) => {
      const { calls, state } = await run('https://a.test/x', ({ url, method }) => {
        if (url !== 'https://a.test/x') return ok;
        return method === 'HEAD' ? { status } : redirect('https://b.test/y');
      });
      expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
        'HEAD https://a.test/x',
        'GET https://a.test/x',
        'HEAD https://b.test/y',
      ]);
      expect(calls[0]!.cancelled()).toBe(true);
      expect(calls[1]!.cancelled()).toBe(true);
      expect(state).toEqual({ hops: 1, finalUrl: 'https://b.test/y' });
    },
  );

  it('cancels every body unread', async () => {
    const { calls } = await run('https://a.test/x', ({ url }) =>
      url.endsWith('/x') ? redirect('/y') : ok,
    );
    expect(calls.every((c) => c.cancelled())).toBe(true);
  });

  it('stops without a finalUrl when the first request fails', async () => {
    const { state } = await run('https://a.test/', () => {
      throw new Error('ECONNREFUSED');
    });
    expect(state).toEqual({ hops: 0, failed: true });
  });

  it('keeps the last URL learned from a Location header when that target fails', async () => {
    const { state } = await run('https://a.test/', ({ url }) => {
      if (url === 'https://a.test/') return redirect('https://b.test/');
      if (url === 'https://b.test/') return redirect('https://c.test/');
      throw new Error('ECONNRESET');
    });
    expect(state).toEqual({ hops: 2, finalUrl: 'https://c.test/', failed: true });
  });

  it('a shortener pointing to a dead host gives hops 1 and finalUrl = Location', async () => {
    const { calls, state } = await run('http://short.test/x', ({ url }) => {
      if (url === 'http://short.test/x') return redirect('https://dead.example.com/landing');
      throw new Error('ENOTFOUND');
    });
    expect(state).toEqual({
      hops: 1,
      finalUrl: 'https://dead.example.com/landing',
      failed: true,
    });
    expect(calls.map((c) => c.url)).toEqual([
      'http://short.test/x',
      'https://dead.example.com/landing',
    ]);
  });

  it.each([
    ['directly', () => new BlockedAddressError()],
    [
      'as the cause of a fetch failure',
      () => new TypeError('fetch failed', { cause: new BlockedAddressError() }),
    ],
  ])('a connect time block %s marks the target refused, not failed', async (_label, make) => {
    const { state } = await run('https://a.test/', ({ url }) => {
      if (url === 'https://a.test/') return redirect('https://internal.test/');
      throw make();
    });
    expect(state).toEqual({ hops: 1, finalUrl: 'https://internal.test/', refused: true });
  });

  it('stops on a redirect with no Location', async () => {
    const { state } = await run('https://a.test/', () => ({ status: 302 }));
    // The redirect's destination is unknown.
    expect(state).toEqual({ hops: 0, unresolved: true });
  });

  it('stops on an unparsable input', async () => {
    const { calls, state } = await run('not a url', () => ok);
    expect(calls).toHaveLength(0);
    expect(state).toEqual({ hops: 0 });
  });

  it('a hanging server stops at the 3 s chain budget with the partial chain', async () => {
    vi.useFakeTimers();
    const fake = createFakeFetch(({ url }, init) => {
      if (url === 'https://a.test/') return redirect('https://b.test/');
      if (url === 'https://b.test/') return redirect('https://slow.test/');
      return hangUntilAborted(init);
    });
    const state: ChainState = { hops: 0 };
    const controller = new AbortController();
    setTimeout(() => controller.abort(), CHAIN_BUDGET_MS);
    const done = resolveChain('https://a.test/', {
      fetch: fake.fetch,
      signal: controller.signal,
      state,
    });
    await vi.advanceTimersByTimeAsync(CHAIN_BUDGET_MS);
    await done;
    expect(CHAIN_BUDGET_MS).toBe(3000);
    expect(state).toEqual({ hops: 2, finalUrl: 'https://slow.test/', failed: true });
  });
});

describe('resolveChain, refused targets (AC-9)', () => {
  const refusedTargets = [
    ['cloud metadata', 'http://169.254.169.254/latest/meta-data/'],
    ['IPv6 loopback', 'http://[::1]/'],
    ['IPv4 loopback', 'http://127.0.0.1/'],
    ['decimal IPv4 loopback', 'http://2130706433/'],
    ['hex IPv4 loopback', 'http://0x7f.1/'],
    ['IPv4 mapped loopback', 'http://[::ffff:127.0.0.1]/'],
    ['private address', 'http://10.0.0.5/'],
    ['port 8080', 'http://example.org:8080/'],
    ['port 22 on https', 'https://example.org:22/'],
    ['file scheme', 'file:///etc/passwd'],
    ['ftp scheme', 'ftp://example.org/'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['credentials in the URL', 'http://user:pass@example.org/'],
    ['username only', 'http://user@example.org/'],
  ] as const;

  it.each(refusedTargets)(
    'records a redirect to %s as finalUrl but never connects to it',
    async (_label, target) => {
      const { calls, state } = await run('https://a.test/', ({ url }) =>
        url === 'https://a.test/' ? redirect(target) : ok,
      );
      expect(calls.map((c) => c.url)).toEqual(['https://a.test/']);
      // Web targets are reported as where the link leads; other schemes are never shown as a destination.
      if (/^https?:/.test(target)) {
        expect(state).toEqual({ hops: 1, finalUrl: new URL(target).href, refused: true });
      } else {
        expect(state).toEqual({ hops: 0, unresolved: true });
      }
    },
  );

  it.each(refusedTargets)(
    'does not fetch a submitted URL pointing at %s',
    async (_label, target) => {
      const { calls, state } = await run(target, () => ok);
      expect(calls).toHaveLength(0);
      expect(state).toEqual({ hops: 0, refused: true });
    },
  );

  it('stops the chain at the refused hop, counting the Location that named it', async () => {
    const { calls, state } = await run('https://a.test/', ({ url }) => {
      if (url === 'https://a.test/') return redirect('https://b.test/');
      return redirect('http://169.254.169.254/');
    });
    expect(calls.map((c) => c.url)).toEqual(['https://a.test/', 'https://b.test/']);
    expect(state).toEqual({ hops: 2, finalUrl: 'http://169.254.169.254/', refused: true });
  });

  it('allows ports 80 and 443 on either scheme', () => {
    for (const u of [
      'http://a.test/',
      'https://a.test/',
      'http://a.test:80/',
      'https://a.test:443/',
      'http://a.test:443/',
      'https://a.test:80/',
    ]) {
      expect(isFetchableUrl(new URL(u))).toBe(true);
    }
  });
});
