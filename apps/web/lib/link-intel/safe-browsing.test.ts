import { describe, expect, it, vi } from 'vitest';
import {
  CLEAN_CACHE_MS,
  createSafeBrowsingClient,
  MATCH_CACHE_MAX_MS,
  mergeFacts,
  SAFE_BROWSING_ENDPOINT,
  SAFE_BROWSING_TIMEOUT_MS,
  type SafeBrowsingFacts,
} from './safe-browsing';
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
          { threatType: 'POTENTIALLY_HARMFUL_APPLICATION', cacheDuration: '60s' },
          { threatType: 'MALWARE', cacheDuration: '600s' },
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
      { status: 200, json: { matches: [{ threatType: 'NEW_THING' }] } },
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

  it('a match is never kept longer than 30 minutes, whatever Google says', async () => {
    const { client, now } = setup(() => phishing('86400s'));
    const facts = await client.lookup(URL_A);
    expect(facts).toMatchObject({ expiresAt: new Date(now() + MATCH_CACHE_MAX_MS).toISOString() });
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

  it('holds at most 2000 entries, oldest out first', async () => {
    const { client } = setup(() => ({ status: 200, json: {} }));
    for (let i = 0; i < 2005; i++) await client.lookup(`http://e${i}.example/`);
    expect(client.size()).toBe(2000);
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
  const flagged = (threat: 'MALWARE' | 'UNWANTED_SOFTWARE'): SafeBrowsingFacts => ({
    status: 'flagged',
    threat,
    expiresAt: 'x',
  });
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
