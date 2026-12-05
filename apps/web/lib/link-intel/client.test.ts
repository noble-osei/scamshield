import { afterEach, describe, expect, it, vi } from 'vitest';
import snapshot from './rdap-bootstrap.json';
import { CHAIN_CACHE_MS, INSPECT_BUDGET_MS, createLinkIntelClient } from './client';
import {
  createFakeFetch,
  hangUntilAborted,
  ok,
  redirect,
  type FakeCall,
  type FakeResponse,
} from './test-helpers';

afterEach(() => vi.useRealTimers());

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse(snapshot.publication) + 60 * 60 * 1000;
const isRdap = (c: FakeCall) => c.url.includes('/domain/');
const registered = (days: number): FakeResponse => ({
  status: 200,
  json: {
    events: [{ eventAction: 'registration', eventDate: new Date(NOW - days * DAY).toISOString() }],
  },
});

function setup(
  handler: (
    call: FakeCall,
    init: Parameters<typeof hangUntilAborted>[0],
  ) => FakeResponse | Promise<FakeResponse>,
) {
  const fake = createFakeFetch(handler);
  let now = NOW;
  const client = createLinkIntelClient({ fetch: fake.fetch, now: () => now });
  return { ...fake, client, advance: (ms: number) => (now += ms) };
}

describe('createLinkIntelClient.inspect', () => {
  it('returns network facts only, with safeBrowsing unavailable', async () => {
    const { client } = setup(() => ok);
    expect(await client.inspect(['https://example.com/a'])).toEqual([
      { input: 'https://example.com/a', hops: 0, safeBrowsing: 'unavailable' },
    ]);
  });

  it('a shortened link shows its final URL and hops, and the age of the page it lands on (AC-8, AC-10)', async () => {
    const { client, calls } = setup((call) => {
      if (isRdap(call))
        return call.url.endsWith('/domain/example.org') ? registered(10) : registered(4000);
      return call.url === 'http://bit.ly/x' ? redirect('https://www.example.org/landing', 301) : ok;
    });
    const [info] = await client.inspect(['http://bit.ly/x']);
    expect(info).toEqual({
      input: 'http://bit.ly/x',
      finalUrl: 'https://www.example.org/landing',
      hops: 1,
      domainAgeDays: 10,
      safeBrowsing: 'unavailable',
    });
    // The shortener's own age is not used for the page it points to.
    expect(calls.filter(isRdap).map((c) => c.url.split('/domain/')[1])).toContain('example.org');
  });

  it('uses the input domain age when there is no redirect to another domain', async () => {
    const { client } = setup((call) => (isRdap(call) ? registered(12) : ok));
    const [info] = await client.inspect(['https://example.com/a']);
    expect(info?.domainAgeDays).toBe(12);
  });

  it('uses the input domain age when the redirect stays on the same domain', async () => {
    const { client, calls } = setup((call) => {
      if (isRdap(call)) return registered(12);
      return call.url === 'https://example.com/a' ? redirect('https://www.example.com/b') : ok;
    });
    const [info] = await client.inspect(['https://example.com/a']);
    expect(info).toMatchObject({
      hops: 1,
      finalUrl: 'https://www.example.com/b',
      domainAgeDays: 12,
    });
    expect(calls.filter(isRdap)).toHaveLength(1);
  });

  it('gives no age for a .gh address and makes no RDAP request for it (AC-10)', async () => {
    const { client, calls } = setup((call) => (isRdap(call) ? registered(3) : ok));
    const [info] = await client.inspect(['https://momo.mtn.com.gh/a']);
    expect(info).toEqual({
      input: 'https://momo.mtn.com.gh/a',
      hops: 0,
      safeBrowsing: 'unavailable',
    });
    expect(calls.filter(isRdap)).toHaveLength(0);
  });

  it('an RDAP failure leaves the age out and does not touch the redirect facts', async () => {
    const { client } = setup((call) => {
      if (isRdap(call)) return { status: 500 };
      return call.url === 'http://a.test/' ? redirect('https://b.example.com/') : ok;
    });
    const [info] = await client.inspect(['http://a.test/']);
    expect(info).toEqual({
      input: 'http://a.test/',
      finalUrl: 'https://b.example.com/',
      hops: 1,
      safeBrowsing: 'unavailable',
    });
  });

  it('does not fetch URLs with credentials, odd ports or private hosts, and still answers', async () => {
    const { client, calls } = setup(() => ok);
    const urls = [
      'http://u:p@example.com/',
      'http://example.com:8080/',
      'http://10.0.0.5/',
      'http://169.254.169.254/',
      'file:///etc/passwd',
    ];
    const infos = await client.inspect(urls);
    expect(infos.map((i) => i.input)).toEqual(urls);
    expect(infos.every((i) => i.hops === 0 && i.finalUrl === undefined)).toBe(true);
    expect(calls.filter((c) => !isRdap(c))).toHaveLength(0);
  });

  it('answers an unparsable input with no facts and makes no request', async () => {
    const { client, calls } = setup(() => ok);
    expect(await client.inspect(['not a url'])).toEqual([
      { input: 'not a url', hops: 0, safeBrowsing: 'unavailable' },
    ]);
    expect(calls).toHaveLength(0);
  });

  it('inspects at most 5 links', async () => {
    const { client } = setup(() => ok);
    const infos = await client.inspect(
      Array.from({ length: 8 }, (_, i) => `https://e${i}.example.com/`),
    );
    expect(infos).toHaveLength(5);
  });

  it('runs all links in parallel (AC-11)', async () => {
    const started: string[] = [];
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const { client } = setup(async (call) => {
      if (isRdap(call)) return { status: 404 };
      started.push(call.url);
      await gate;
      return ok;
    });
    const urls = [
      'https://a.example.com/',
      'https://b.example.com/',
      'https://c.example.com/',
      'https://d.example.com/',
      'https://e.example.com/',
    ];
    const pending = client.inspect(urls);
    await vi.waitFor(() => expect(started).toHaveLength(5));
    release();
    expect(await pending).toHaveLength(5);
  });

  it('resolves within 3.5 s whatever the network does, with what it knows (AC-11)', async () => {
    vi.useFakeTimers();
    // Ignores the abort signal on purpose: a fetch that never settles.
    const { client } = setup(() => new Promise<never>(() => {}));
    const pending = client.inspect(['https://a.example.com/', 'https://b.example.com/']);
    await vi.advanceTimersByTimeAsync(INSPECT_BUDGET_MS);
    const infos = await pending;
    expect(INSPECT_BUDGET_MS).toBe(3500);
    expect(infos).toEqual([
      { input: 'https://a.example.com/', hops: 0, safeBrowsing: 'unavailable' },
      { input: 'https://b.example.com/', hops: 0, safeBrowsing: 'unavailable' },
    ]);
  });

  it('keeps the partial chain when the 3 s chain budget runs out (AC-8)', async () => {
    vi.useFakeTimers();
    const { client } = setup((call, init) => {
      if (isRdap(call)) return { status: 404 };
      if (call.url === 'https://a.example.com/') return redirect('https://b.example.org/');
      if (call.url === 'https://b.example.org/') return redirect('https://c.example.net/');
      return hangUntilAborted(init);
    });
    const pending = client.inspect(['https://a.example.com/']);
    await vi.advanceTimersByTimeAsync(3000);
    const [info] = await pending;
    expect(info).toEqual({
      input: 'https://a.example.com/',
      finalUrl: 'https://c.example.net/',
      hops: 2,
      safeBrowsing: 'unavailable',
    });
  });

  it('a shortener pointing to a dead host gives hops 1, finalUrl = Location, and the age of that domain', async () => {
    const { client, calls } = setup((call) => {
      if (isRdap(call)) return registered(5);
      if (call.url === 'http://short.test/x') return redirect('https://dead.example.com/landing');
      throw new Error('ENOTFOUND');
    });
    const [info] = await client.inspect(['http://short.test/x']);
    expect(info).toEqual({
      input: 'http://short.test/x',
      finalUrl: 'https://dead.example.com/landing',
      hops: 1,
      domainAgeDays: 5,
      safeBrowsing: 'unavailable',
    });
    expect(calls.filter(isRdap).map((c) => c.url)).toEqual([
      expect.stringContaining('/domain/example.com'),
    ]);
  });

  it.each([
    ['the metadata address', 'http://169.254.169.254/latest/meta-data/'],
    ['an IPv6 loopback', 'http://[::1]/'],
    ['a private address', 'http://10.0.0.5/admin'],
    ['localhost', 'http://localhost/'],
  ])(
    'a redirect to %s sets finalUrl, makes no connection and no RDAP request',
    async (_label, target) => {
      const { client, calls } = setup((call) => {
        if (isRdap(call)) return registered(5);
        return call.url === 'http://short.test/x' ? redirect(target) : ok;
      });
      const [info] = await client.inspect(['http://short.test/x']);
      expect(info).toEqual({
        input: 'http://short.test/x',
        finalUrl: new URL(target).href,
        hops: 1,
        safeBrowsing: 'unavailable',
      });
      expect(calls.map((c) => c.url)).toEqual(['http://short.test/x']);
    },
  );

  it('does not cache a chain that ended on a failed request, so a blip is not served for 10 minutes', async () => {
    let failing = true;
    const { client, calls } = setup((call) => {
      if (isRdap(call)) return { status: 404 };
      if (failing) throw new Error('ECONNRESET');
      return call.url === 'https://a.example.com/' ? redirect('https://b.example.org/') : ok;
    });
    const [first] = await client.inspect(['https://a.example.com/']);
    expect(first).toMatchObject({ hops: 0 });
    failing = false;
    const [second] = await client.inspect(['https://a.example.com/']);
    expect(second).toMatchObject({ finalUrl: 'https://b.example.org/', hops: 1 });
    expect(calls.filter((c) => !isRdap(c)).length).toBeGreaterThan(1);
  });

  it('looks a repeated link up once but answers for every copy', async () => {
    const { client, calls } = setup(() => ok);
    const infos = await client.inspect(['https://a.example.com/', 'https://a.example.com/']);
    expect(infos).toHaveLength(2);
    expect(infos[0]).toEqual(infos[1]);
    expect(calls.filter((c) => !isRdap(c))).toHaveLength(1);
  });

  it('caches redirect chains for 10 minutes, then looks again (AC-11)', async () => {
    const { client, calls, advance } = setup((call) => {
      if (isRdap(call)) return { status: 404 };
      return call.url === 'http://a.example.com/' ? redirect('https://b.example.org/') : ok;
    });
    const chainCalls = () => calls.filter((c) => !isRdap(c)).length;
    const first = await client.inspect(['http://a.example.com/']);
    const after = chainCalls();
    const second = await client.inspect(['http://a.example.com/']);
    expect(second).toEqual(first);
    expect(chainCalls()).toBe(after);
    advance(CHAIN_CACHE_MS + 1);
    await client.inspect(['http://a.example.com/']);
    expect(chainCalls()).toBeGreaterThan(after);
  });

  it('caches domain ages for 24 hours across inspects (AC-11)', async () => {
    const { client, calls } = setup((call) => (isRdap(call) ? registered(9) : ok));
    await client.inspect(['https://example.com/a']);
    await client.inspect(['https://example.com/b']);
    expect(calls.filter(isRdap)).toHaveLength(1);
  });

  it('never reads a response body from a submitted URL, only RDAP answers', async () => {
    const { client, calls } = setup((call) => {
      if (isRdap(call)) return registered(2);
      return call.url === 'http://a.example.com/' ? redirect('https://b.example.org/') : ok;
    });
    await client.inspect(['http://a.example.com/', 'https://c.example.net/']);
    const submitted = calls.filter((c) => !isRdap(c));
    expect(submitted.length).toBeGreaterThan(0);
    expect(submitted.every((c) => !c.jsonRead() && c.cancelled())).toBe(true);
    expect(calls.filter(isRdap).every((c) => c.jsonRead())).toBe(true);
  });
});
