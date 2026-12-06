import { describe, expect, it, vi } from 'vitest';
import {
  CLEAN_CACHE_MS,
  createSafeBrowsingClient,
  mergeFacts,
  SAFE_BROWSING_ENDPOINT,
  SAFE_BROWSING_TIMEOUT_MS,
  type SafeBrowsingFacts,
} from './safe-browsing';
import pkg from '../../package.json';
import { createFakeFetch, type FakeResponse } from './test-helpers';

const URL_A = 'http://testsafebrowsing.appspot.com/s/phishing.html';
const KEY = 'AIzaSECRETKEY';

function setup(
  respond: (body: unknown, n: number, signal?: AbortSignal) => FakeResponse | Promise<FakeResponse>,
  key: string | undefined = KEY,
) {
  let t = 1_000_000;
  const bodies: unknown[] = [];
  const fake = createFakeFetch(async (call, init) => {
    const body = JSON.parse(String((init as { body?: string }).body));
    bodies.push(body);
    void call;
    return respond(body, bodies.length, init.signal);
  });
  const client = createSafeBrowsingClient({ fetch: fake.fetch, now: () => t, getKey: () => key });
  return { client, fake, bodies, advance: (ms: number) => (t += ms), now: () => t };
}

const phishing = (cacheDuration = '300.000s') => ({
  status: 200,
  json: {
    matches: [
      {
        threatType: 'SOCIAL_ENGINEERING',
        platformType: 'ANY_PLATFORM',
        threatEntryType: 'URL',
        threat: { url: URL_A },
        cacheDuration,
      },
    ],
  },
});

describe('request', () => {
  it('POSTs the four threat types, ANY_PLATFORM and one URL entry, with the key in the query only', async () => {
    const { client, fake, bodies } = setup(() => ({ status: 200, json: {} }));
    await client.lookup(URL_A);
    const call = fake.calls[0]!;
    expect(call.url).toBe(`${SAFE_BROWSING_ENDPOINT}?key=${KEY}`);
    expect(call.method).toBe('POST');
    expect(bodies[0]).toMatchObject({
      threatInfo: {
        threatTypes: [
          'MALWARE',
          'SOCIAL_ENGINEERING',
          'UNWANTED_SOFTWARE',
          'POTENTIALLY_HARMFUL_APPLICATION',
        ],
        platformTypes: ['ANY_PLATFORM'],
        threatEntryTypes: ['URL'],
        threatEntries: [{ url: URL_A }],
      },
    });
    expect(JSON.stringify(bodies[0])).not.toContain(KEY);
  });

  it('sends the web app version as clientVersion', async () => {
    const { client, bodies } = setup(() => ({ status: 200, json: {} }));
    await client.lookup(URL_A);
    expect((bodies[0] as { client: unknown }).client).toEqual({
      clientId: 'scamshield',
      clientVersion: pkg.version,
    });
  });

  it('never reads a body for the submitted URL: only Google is called', async () => {
    const { client, fake } = setup(() => ({ status: 200, json: {} }));
    await client.lookup(URL_A);
    expect(fake.calls.every((c) => c.url.startsWith(SAFE_BROWSING_ENDPOINT))).toBe(true);
  });
});

describe('answers', () => {
  it('{} is not-flagged', async () => {
    const { client } = setup(() => ({ status: 200, json: {} }));
    expect(await client.lookup(URL_A)).toEqual({ status: 'not-flagged' });
  });

  it('a match is flagged with its threat type and the end of its cache window', async () => {
    const { client, now } = setup(() => phishing('300.000s'));
    const facts = await client.lookup(URL_A);
    expect(facts).toEqual({
      status: 'flagged',
      threat: 'SOCIAL_ENGINEERING',
      expiresAt: new Date(now() + 300_000).toISOString(),
    });
  });

  it('several matches report the most serious threat and the shortest window', async () => {
    const { client, now } = setup(() => ({
      status: 200,
      json: {
        matches: [
          {
            threatType: 'POTENTIALLY_HARMFUL_APPLICATION',
            cacheDuration: '60s',
            threat: { url: URL_A },
          },
          { threatType: 'MALWARE', cacheDuration: '600s', threat: { url: URL_A } },
        ],
      },
    }));
    expect(await client.lookup(URL_A)).toEqual({
      status: 'flagged',
      threat: 'MALWARE',
      expiresAt: new Date(now() + 60_000).toISOString(),
    });
  });

  it.each([
    ['a 403 (key rejected)', { status: 403 }],
    ['a 429', { status: 429 }],
    ['a 500', { status: 500 }],
    ['invalid JSON shape', { status: 200, json: { matches: 'nope' } }],
    [
      'a threat type we do not know',
      { status: 200, json: { matches: [{ threatType: 'NEW_THING', threat: { url: URL_A } }] } },
    ],
  ])('%s is unavailable, never clean, and is not cached', async (_l, res) => {
    const { client, fake } = setup(() => res);
    expect(await client.lookup(URL_A)).toEqual({ status: 'unavailable' });
    expect(client.size()).toBe(0);
    await client.lookup(URL_A);
    expect(fake.calls).toHaveLength(2);
  });

  it('no key is unavailable and makes no request', async () => {
    const { client, fake } = setup(() => ({ status: 200, json: {} }), '  ');
    expect(await client.lookup(URL_A)).toEqual({ status: 'unavailable' });
    expect(fake.calls).toHaveLength(0);
  });

  it('a thrown request is unavailable and leaks neither URL nor key', async () => {
    const { client } = setup(() => {
      throw new Error(`boom ${URL_A} ${KEY}`);
    });
    const facts = await client.lookup(URL_A);
    expect(facts).toEqual({ status: 'unavailable' });
    expect(JSON.stringify(facts)).not.toContain(KEY);
  });

  it('gives up after 2 s', async () => {
    vi.useFakeTimers();
    try {
      const { client } = setup(
        (_b, _n, signal) =>
          new Promise<FakeResponse>((_resolve, reject) =>
            signal?.addEventListener('abort', () => reject(new Error('aborted'))),
          ),
      );
      const p = client.lookup(URL_A);
      await vi.advanceTimersByTimeAsync(SAFE_BROWSING_TIMEOUT_MS + 1);
      expect(await p).toEqual({ status: 'unavailable' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('caches', () => {
  it('a match is served from cache for its cacheDuration, then asked again', async () => {
    const { client, fake, advance } = setup(() => phishing('300s'));
    await client.lookup(URL_A);
    advance(299_000);
    await client.lookup(URL_A);
    expect(fake.calls).toHaveLength(1);
    advance(2_000);
    await client.lookup(URL_A);
    expect(fake.calls).toHaveLength(2);
  });

  it('a 3600 s match is cached for the full 3600 s with no re-query, then asked again', async () => {
    const { client, fake, advance, now } = setup(() => phishing('3600s'));
    const t0 = now();
    const facts = await client.lookup(URL_A);
    expect(facts).toMatchObject({ expiresAt: new Date(t0 + 3_600_000).toISOString() });
    advance(3_599_000);
    expect(await client.lookup(URL_A)).toEqual(facts);
    expect(fake.calls).toHaveLength(1);
    advance(2_000);
    await client.lookup(URL_A);
    expect(fake.calls).toHaveLength(2);
  });

  it('a link takes the earliest expiry: input at t=0 for 300 s and final at t=240 for 300 s gives t=300', async () => {
    const URL_FINAL = 'https://landing.example.org/page';
    const { client, advance, now } = setup((body) => {
      const first = (body as { threatInfo: { threatEntries: { url: string }[] } }).threatInfo
        .threatEntries[0]!.url;
      return {
        status: 200,
        json: {
          matches: [{ threatType: 'MALWARE', threat: { url: first }, cacheDuration: '300s' }],
        },
      };
    });
    const t0 = now();
    const input = await client.lookup(URL_A);
    advance(240_000);
    const final = await client.lookup(URL_FINAL);
    const merged = mergeFacts([input, final]);
    expect(merged).toMatchObject({
      status: 'flagged',
      expiresAt: new Date(t0 + 300_000).toISOString(),
    });
    // Not t=540: the warning must not outlive the first answer.
    expect(Date.parse((merged as { expiresAt: string }).expiresAt)).toBeLessThan(t0 + 540_000);
  });

  it('a clean answer is kept for 5 minutes', async () => {
    const { client, fake, advance } = setup(() => ({ status: 200, json: {} }));
    await client.lookup(URL_A);
    advance(CLEAN_CACHE_MS - 1000);
    await client.lookup(URL_A);
    expect(fake.calls).toHaveLength(1);
    advance(2000);
    await client.lookup(URL_A);
    expect(fake.calls).toHaveLength(2);
  });

  it('holds at most 2000 entries, dropping the oldest clean result first', async () => {
    const { client, fake } = setup(() => ({ status: 200, json: {} }));
    for (let i = 0; i < 2005; i++) await client.lookup(`http://e${i}.example/`);
    expect(client.size()).toBe(2000);
    const calls = fake.calls.length;
    // The newest are still cached...
    await client.lookup('http://e2004.example/');
    await client.lookup('http://e2000.example/');
    expect(fake.calls.length).toBe(calls);
    // ...and the oldest were the ones dropped.
    await client.lookup('http://e0.example/');
    expect(fake.calls.length).toBe(calls + 1);
  });

  it('a 3600 s match survives eviction while the cache fills with clean results', async () => {
    const MATCH = 'http://listed.example/';
    const { client, fake } = setup((body) => {
      const url = (body as { threatInfo: { threatEntries: { url: string }[] } }).threatInfo
        .threatEntries[0]!.url;
      return url === MATCH
        ? {
            status: 200,
            json: { matches: [{ threatType: 'MALWARE', threat: { url }, cacheDuration: '3600s' }] },
          }
        : { status: 200, json: {} };
    });
    await client.lookup(MATCH);
    for (let i = 0; i < 2100; i++) await client.lookup(`http://clean${i}.example/`);
    expect(client.size()).toBe(2000);
    const calls = fake.calls.length;
    // Still served from cache: it was never the one dropped.
    expect(await client.lookup(MATCH)).toMatchObject({ status: 'flagged' });
    expect(fake.calls.length).toBe(calls);
  });

  it('expired entries are dropped first when the cache is full', async () => {
    const LISTED = 'http://listed.example/';
    const { client, fake, advance } = setup((body) => {
      const url = (body as { threatInfo: { threatEntries: { url: string }[] } }).threatInfo
        .threatEntries[0]!.url;
      return url === LISTED
        ? {
            status: 200,
            json: { matches: [{ threatType: 'MALWARE', threat: { url }, cacheDuration: '60s' }] },
          }
        : { status: 200, json: {} };
    });
    await client.lookup(LISTED);
    advance(61_000); // the match has now expired
    for (let i = 0; i < 1999; i++) await client.lookup(`http://c${i}.example/`);
    expect(client.size()).toBe(2000);
    await client.lookup('http://one-more.example/');
    expect(client.size()).toBe(2000);
    const calls = fake.calls.length;
    // The oldest clean result survived: the expired match made the room.
    await client.lookup('http://c0.example/');
    expect(fake.calls.length).toBe(calls);
    // The expired match is asked about again.
    await client.lookup(LISTED);
    expect(fake.calls.length).toBe(calls + 1);
  });

  it('a cache full of unexpired matches does not cache new clean results, and keeps every match', async () => {
    const { client, fake } = setup((body) => {
      const url = (body as { threatInfo: { threatEntries: { url: string }[] } }).threatInfo
        .threatEntries[0]!.url;
      return url.startsWith('http://bad')
        ? {
            status: 200,
            json: { matches: [{ threatType: 'MALWARE', threat: { url }, cacheDuration: '3600s' }] },
          }
        : { status: 200, json: {} };
    });
    for (let i = 0; i < 2000; i++) await client.lookup(`http://bad${i}.example/`);
    expect(client.size()).toBe(2000);
    expect(await client.lookup('http://fresh.example/')).toEqual({ status: 'not-flagged' });
    expect(client.size()).toBe(2000);
    // The new clean answer was not stored, so asking again goes to Google. Every match is still cached.
    const calls = fake.calls.length;
    await client.lookup('http://fresh.example/');
    expect(fake.calls.length).toBe(calls + 1);
    await client.lookup('http://bad0.example/');
    await client.lookup('http://bad1999.example/');
    expect(fake.calls.length).toBe(calls + 1);
  });

  it('concurrent lookups of one URL share one request', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const { client, fake } = setup(async () => {
      await gate;
      return { status: 200, json: {} };
    });
    const a = client.lookup(URL_A);
    const b = client.lookup(URL_A);
    release();
    expect(await Promise.all([a, b])).toEqual([
      { status: 'not-flagged' },
      { status: 'not-flagged' },
    ]);
    expect(fake.calls).toHaveLength(1);
  });
});

describe('mergeFacts', () => {
  const flagged = (
    threat:
      'SOCIAL_ENGINEERING' | 'MALWARE' | 'POTENTIALLY_HARMFUL_APPLICATION' | 'UNWANTED_SOFTWARE',
    expiresAt = '2026-12-06T01:00:00.000Z',
  ): SafeBrowsingFacts => ({ status: 'flagged', threat, expiresAt });
  it('a warning on either address wins, the more serious first', () => {
    expect(mergeFacts([{ status: 'not-flagged' }, flagged('MALWARE')])).toMatchObject({
      threat: 'MALWARE',
    });
    expect(mergeFacts([flagged('UNWANTED_SOFTWARE'), flagged('MALWARE')])).toMatchObject({
      threat: 'MALWARE',
    });
    expect(mergeFacts([{ status: 'unavailable' }, flagged('MALWARE')]).status).toBe('flagged');
  });
  it('clean only when every lookup said clean', () => {
    expect(mergeFacts([{ status: 'not-flagged' }, { status: 'not-flagged' }]).status).toBe(
      'not-flagged',
    );
    expect(mergeFacts([{ status: 'not-flagged' }, { status: 'unavailable' }]).status).toBe(
      'unavailable',
    );
    expect(mergeFacts([]).status).toBe('unavailable');
  });
});

describe('batching (AC-1, AC-4)', () => {
  const URL_B = 'https://landing.example.org/page';
  const matchFor = (url: string, threatType: string, cacheDuration: string) => ({
    threatType,
    threat: { url },
    cacheDuration,
  });

  it('asks about several URLs in one request and answers each', async () => {
    const { client, fake, bodies } = setup((body) => {
      const urls = (
        body as { threatInfo: { threatEntries: { url: string }[] } }
      ).threatInfo.threatEntries.map((e) => e.url);
      return {
        status: 200,
        json: { matches: urls.includes(URL_B) ? [matchFor(URL_B, 'MALWARE', '120s')] : [] },
      };
    });
    const [a, b] = await client.lookupMany([URL_A, URL_B]);
    expect(fake.calls).toHaveLength(1);
    expect(
      (bodies[0] as { threatInfo: { threatEntries: unknown[] } }).threatInfo.threatEntries,
    ).toEqual([{ url: URL_A }, { url: URL_B }]);
    expect(a).toEqual({ status: 'not-flagged' });
    expect(b).toMatchObject({ status: 'flagged', threat: 'MALWARE' });
  });

  it('one URL with several matches reports the most severe type: social engineering first', async () => {
    const { client } = setup(() => ({
      status: 200,
      json: {
        matches: [
          matchFor(URL_A, 'UNWANTED_SOFTWARE', '60s'),
          matchFor(URL_A, 'MALWARE', '600s'),
          matchFor(URL_A, 'SOCIAL_ENGINEERING', '300s'),
          matchFor(URL_A, 'POTENTIALLY_HARMFUL_APPLICATION', '900s'),
        ],
      },
    }));
    expect(await client.lookup(URL_A)).toMatchObject({ threat: 'SOCIAL_ENGINEERING' });
  });

  it('a match for a URL that was not asked about is ignored', async () => {
    const { client } = setup(() => ({
      status: 200,
      json: { matches: [matchFor('http://other.example/', 'MALWARE', '300s')] },
    }));
    expect(await client.lookup(URL_A)).toEqual({ status: 'not-flagged' });
  });

  it('only URLs that are not cached go to Google', async () => {
    const { client, bodies } = setup(() => ({ status: 200, json: {} }));
    await client.lookup(URL_A);
    await client.lookupMany([URL_A, URL_B]);
    expect(bodies).toHaveLength(2);
    expect(
      (bodies[1] as { threatInfo: { threatEntries: unknown[] } }).threatInfo.threatEntries,
    ).toEqual([{ url: URL_B }]);
  });

  it('a batch and a single lookup of the same URL share the one request', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const { client, fake } = setup(async () => {
      await gate;
      return { status: 200, json: {} };
    });
    const single = client.lookup(URL_A);
    const many = client.lookupMany([URL_A]);
    release();
    await Promise.all([single, many]);
    expect(fake.calls).toHaveLength(1);
  });

  it('the request is aborted when every caller has given up, and it is not reused', async () => {
    const signals: AbortSignal[] = [];
    const { client, fake } = setup((_b, _n, signal) => {
      if (signal) signals.push(signal);
      return new Promise<FakeResponse>((_r, reject) =>
        signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    });
    const c = new AbortController();
    const first = client.lookup(URL_A, c.signal);
    c.abort();
    expect(await first).toEqual({ status: 'unavailable' });
    expect(signals[0]?.aborted).toBe(true);
    // A new caller starts its own request instead of inheriting the cancelled one.
    void client.lookup(URL_A);
    expect(fake.calls).toHaveLength(2);
  });

  it('expiry is the smallest cacheDuration among the matches, uncapped', async () => {
    const { client, now } = setup(() => ({
      status: 200,
      json: {
        matches: [
          matchFor(URL_A, 'MALWARE', '86400s'),
          matchFor(URL_A, 'SOCIAL_ENGINEERING', '900s'),
        ],
      },
    }));
    expect(await client.lookup(URL_A)).toMatchObject({
      expiresAt: new Date(now() + 900_000).toISOString(),
    });
  });
});

describe('review fixes', () => {
  const matchFor = (url: string, threatType: string, cacheDuration: string) => ({
    threatType,
    threat: { url },
    cacheDuration,
  });

  it('a 200 with a match that has no URL is unavailable, never clean, and is not cached', async () => {
    const { client } = setup(() => ({
      status: 200,
      json: { matches: [{ threatType: 'MALWARE', cacheDuration: '300s' }] },
    }));
    expect(await client.lookup(URL_A)).toEqual({ status: 'unavailable' });
    expect(client.size()).toBe(0);
  });

  it('each match is kept for its own cacheDuration: the URL is not asked again before the longest ends', async () => {
    const { client, fake, advance, now } = setup(() => ({
      status: 200,
      json: {
        matches: [matchFor(URL_A, 'SOCIAL_ENGINEERING', '60s'), matchFor(URL_A, 'MALWARE', '600s')],
      },
    }));
    const t0 = now();
    expect(await client.lookup(URL_A)).toEqual({
      status: 'flagged',
      threat: 'SOCIAL_ENGINEERING',
      expiresAt: new Date(t0 + 60_000).toISOString(),
    });
    advance(61_000);
    // The 60 s match has ended; the 600 s one is still valid, and no request is sent.
    expect(await client.lookup(URL_A)).toEqual({
      status: 'flagged',
      threat: 'MALWARE',
      expiresAt: new Date(t0 + 600_000).toISOString(),
    });
    expect(fake.calls).toHaveLength(1);
    advance(540_000);
    await client.lookup(URL_A);
    expect(fake.calls).toHaveLength(2);
  });

  it('a cache hit is still answered when the batch evicts it', async () => {
    const { client, fake } = setup(() => ({ status: 200, json: {} }));
    for (let i = 0; i < 2000; i++) await client.lookup(`http://f${i}.example/`);
    expect(client.size()).toBe(2000);
    // f0 is the oldest clean entry. Asking for [f0, new] inserts `new`, which evicts f0.
    const [a, b] = await client.lookupMany(['http://f0.example/', 'http://new.example/']);
    expect(a).toEqual({ status: 'not-flagged' });
    expect(b).toEqual({ status: 'not-flagged' });
    // Only the new URL went to Google: f0 was answered from the entry held at the start.
    expect(fake.calls).toHaveLength(2001);
  });

  it('a caller that has already given up starts no request', async () => {
    const { client, fake } = setup(() => ({ status: 200, json: {} }));
    const c = new AbortController();
    c.abort();
    expect(await client.lookupMany([URL_A], c.signal)).toEqual([{ status: 'unavailable' }]);
    expect(fake.calls).toHaveLength(0);
    // Valid cache hits are still answered for it.
    await client.lookup(URL_A);
    expect(await client.lookupMany([URL_A], c.signal)).toEqual([{ status: 'not-flagged' }]);
  });
});
