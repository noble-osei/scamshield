import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLinkIntelClient, INSPECT_BUDGET_MS } from './client';
import { SAFE_BROWSING_ENDPOINT } from './safe-browsing';
import {
  createFakeFetch,
  hangUntilAborted,
  ok,
  redirect,
  type FakeCall,
  type FakeResponse,
} from './test-helpers';
import type { SafeBrowsingLogLine } from './safe-browsing';
import type { FetchInit } from './types';

afterEach(() => vi.useRealTimers());

const isSb = (c: FakeCall) => c.url.startsWith(SAFE_BROWSING_ENDPOINT);
const isRdap = (c: FakeCall) => c.url.includes('/domain/');
const SB_URL = 'http://bit.ly/x';
const LANDING = 'https://landing.example.org/page';

/** The matches Google would send for `url`. */
const flaggedFor = (url: string): FakeResponse => ({
  status: 200,
  json: { matches: [{ threatType: 'MALWARE', cacheDuration: '300s', threat: { url } }] },
});

interface Handlers {
  sb?: (url: string, call: FakeCall, init: FetchInit) => FakeResponse | Promise<FakeResponse>;
  web?: (call: FakeCall) => FakeResponse | Promise<FakeResponse>;
}

function setup(h: Handlers = {}, key: string | null = 'test-key') {
  const sbUrls: string[] = [];
  const sbRequests: string[][] = [];
  const logs: SafeBrowsingLogLine[] = [];
  const fake = createFakeFetch(async (call, init) => {
    if (isSb(call)) {
      const urls = (
        JSON.parse(String(init.body)) as { threatInfo: { threatEntries: { url: string }[] } }
      ).threatInfo.threatEntries.map((e) => e.url);
      sbUrls.push(...urls);
      sbRequests.push(urls);
      // Answer per URL with the test's handler, then fold the answers into one response.
      const matches: unknown[] = [];
      for (const url of urls) {
        const res = h.sb ? await h.sb(url, call, init) : { status: 200, json: {} };
        if (res.status !== 200) return res;
        matches.push(...((res.json as { matches?: unknown[] })?.matches ?? []));
      }
      return { status: 200, json: { matches } };
    }
    if (isRdap(call)) return { status: 404 };
    return h.web ? h.web(call) : ok;
  });
  const client = createLinkIntelClient({
    fetch: fake.fetch,
    now: () => Date.now(),
    safeBrowsingKey: () => key ?? undefined,
    safeBrowsingLog: (line) => logs.push(line),
  });
  return { ...fake, client, sbUrls, sbRequests, logs };
}

const toLanding = (call: FakeCall) => (call.url === SB_URL ? redirect(LANDING, 301) : ok);

describe('Safe Browsing in link intel', () => {
  it('a clean link with no redirect is not-flagged after one lookup', async () => {
    const { client, sbUrls } = setup();
    const [info] = await client.inspect(['https://example.com/a']);
    expect(info).toMatchObject({ safeBrowsing: 'not-flagged' });
    expect(info).not.toHaveProperty('safeBrowsingThreat');
    expect(sbUrls).toEqual(['https://example.com/a']);
  });

  it('checks both the submitted address and where it lands', async () => {
    const { client, sbUrls } = setup({ web: toLanding });
    const [info] = await client.inspect([SB_URL]);
    expect([...sbUrls].sort()).toEqual([LANDING, SB_URL].sort());
    expect(info).toMatchObject({ finalUrl: LANDING, safeBrowsing: 'not-flagged' });
  });

  it('a warning on the landing page flags the link with its threat type and expiry', async () => {
    const { client } = setup({
      web: toLanding,
      sb: (url) => (url === LANDING ? flaggedFor(LANDING) : { status: 200, json: {} }),
    });
    const [info] = await client.inspect([SB_URL]);
    expect(info).toMatchObject({ safeBrowsing: 'flagged', safeBrowsingThreat: 'MALWARE' });
    expect(Number.isNaN(Date.parse(info!.safeBrowsingExpiresAt!))).toBe(false);
  });

  it('a warning on the submitted address flags the link even when the landing page is clean', async () => {
    const { client } = setup({
      web: toLanding,
      sb: (url) => (url === SB_URL ? flaggedFor(SB_URL) : { status: 200, json: {} }),
    });
    const [info] = await client.inspect([SB_URL]);
    expect(info?.safeBrowsing).toBe('flagged');
  });

  it('a refused redirect target is never sent to Google, and the link is not called clean', async () => {
    const { client, calls, sbUrls } = setup({
      web: (call) => (call.url === SB_URL ? redirect('http://169.254.169.254/latest', 302) : ok),
    });
    const [info] = await client.inspect([SB_URL]);
    // Kept as evidence only: nothing about it leaves the server.
    expect(info?.finalUrl).toBe('http://169.254.169.254/latest');
    expect(sbUrls).toEqual([SB_URL]);
    expect(calls.filter((c) => c.url.includes('169.254'))).toHaveLength(0);
    // The destination check was skipped, so a clean submitted address cannot make the link clean.
    expect(info?.safeBrowsing).toBe('unavailable');
  });

  it('a warning on the submitted address still flags a link whose target was refused', async () => {
    const { client } = setup({
      web: (call) => (call.url === SB_URL ? redirect('http://169.254.169.254/latest', 302) : ok),
      sb: (url) => flaggedFor(url),
    });
    expect((await client.inspect([SB_URL]))[0]?.safeBrowsing).toBe('flagged');
  });

  it('a chain stopped by the hop cap is unavailable, not clean', async () => {
    let n = 0;
    const { client } = setup({
      web: (call) =>
        call.url.startsWith('http://hops.example/') ? redirect(`http://hops.example/${++n}`) : ok,
    });
    const [info] = await client.inspect(['http://hops.example/0']);
    expect(info?.hops).toBe(5);
    expect(info?.safeBrowsing).toBe('unavailable');
  });

  it('exactly five redirects ending on a normal answer is checked at the landing address and can be clean', async () => {
    let n = 0;
    const { client, sbUrls } = setup({
      web: (call) =>
        call.url === 'http://five.example/5' ? ok : redirect(`http://five.example/${++n}`),
    });
    const [info] = await client.inspect(['http://five.example/0']);
    expect(sbUrls).toContain('http://five.example/5');
    expect(info?.safeBrowsing).toBe('not-flagged');
  });

  it('a redirect with no Location leaves the landing address unknown', async () => {
    const { client } = setup({ web: (call) => (call.url === SB_URL ? { status: 302 } : ok) });
    expect((await client.inspect([SB_URL]))[0]?.safeBrowsing).toBe('unavailable');
  });

  it('an unavailable lookup on either address is unavailable, never clean', async () => {
    const landingFails = setup({
      web: toLanding,
      sb: (url) => (url === LANDING ? { status: 500 } : { status: 200, json: {} }),
    });
    expect((await landingFails.client.inspect([SB_URL]))[0]?.safeBrowsing).toBe('unavailable');
    const inputFails = setup({
      web: toLanding,
      sb: (url) => (url === SB_URL ? { status: 403 } : { status: 200, json: {} }),
    });
    expect((await inputFails.client.inspect([SB_URL]))[0]?.safeBrowsing).toBe('unavailable');
  });

  it('a redirect chain that failed means the landing page is unknown, so not clean', async () => {
    const { client } = setup({
      web: () => {
        throw new Error('network down');
      },
    });
    const [info] = await client.inspect(['https://example.com/a']);
    expect(info?.safeBrowsing).toBe('unavailable');
  });

  it('with no key there is no request to Google and the link is unavailable', async () => {
    const { client, sbUrls } = setup({}, null);
    const [info] = await client.inspect(['https://example.com/a']);
    expect(sbUrls).toHaveLength(0);
    expect(info?.safeBrowsing).toBe('unavailable');
  });

  it('starts the submitted address lookup at once, in parallel with the redirect chain', async () => {
    // The redirect hop only answers after Google was asked. If the lookup waited for the chain,
    // neither would move and the 3.5 s deadline would return no final URL.
    let askedGoogle: () => void = () => {};
    const gate = new Promise<void>((r) => (askedGoogle = r));
    const { client } = setup({
      web: async (call) => {
        await gate;
        return toLanding(call);
      },
      sb: (url) => {
        if (url === SB_URL) askedGoogle();
        return { status: 200, json: {} };
      },
    });
    const [info] = await client.inspect([SB_URL]);
    expect(info).toMatchObject({ finalUrl: LANDING, safeBrowsing: 'not-flagged' });
  });

  it('the 3.5 s deadline, not the request own 2 s timer, ends a lookup that starts late', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const { client } = setup({
      // The hop answers at 2.9 s (inside the 3 s chain budget), so the final lookup starts near the
      // deadline. Its own 2 s timer would not fire until about 4.9 s.
      web: async (call) => {
        if (call.url !== SB_URL) return ok;
        await new Promise((r) => setTimeout(r, 2900));
        return redirect(LANDING, 301);
      },
      sb: (url, _call, init) => {
        if (url === LANDING && init.signal) signals.push(init.signal);
        return url === LANDING ? hangUntilAborted(init) : { status: 200, json: {} };
      },
    });
    let settled = false;
    const p = client.inspect([SB_URL]).then((r) => {
      settled = true;
      return r;
    });
    await vi.advanceTimersByTimeAsync(2950);
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(INSPECT_BUDGET_MS - 2950 + 10);
    // Back at 3.51 s, well before the request's own timer (4.9 s), and the request was aborted.
    expect(settled).toBe(true);
    expect(signals[0]?.aborted).toBe(true);
    const [info] = await p;
    expect(info).toMatchObject({ input: SB_URL, finalUrl: LANDING, safeBrowsing: 'unavailable' });
  });

  it('a check costs at most two requests: every submitted address, then every final address', async () => {
    const A = 'http://a.example/x';
    const B = 'http://b.example/y';
    const C = 'http://c.example/z';
    const { client, sbRequests } = setup({
      web: (call) =>
        call.url === A
          ? redirect('https://a-landing.example/', 301)
          : call.url === B
            ? redirect('https://b-landing.example/', 301)
            : ok,
    });
    const infos = await client.inspect([A, B, C]);
    expect(sbRequests).toHaveLength(2);
    expect([...sbRequests[0]!].sort()).toEqual([A, B, C].sort());
    expect([...sbRequests[1]!].sort()).toEqual([
      'https://a-landing.example/',
      'https://b-landing.example/',
    ]);
    expect(infos.map((i) => i.safeBrowsing)).toEqual(['not-flagged', 'not-flagged', 'not-flagged']);
  });

  it('with no redirects there is only the first request', async () => {
    const { client, sbRequests } = setup();
    await client.inspect(['https://one.example/', 'https://two.example/']);
    expect(sbRequests).toHaveLength(1);
  });

  it('a cached answer is not asked again on the next check', async () => {
    const { client, sbRequests } = setup();
    await client.inspect(['https://one.example/']);
    await client.inspect(['https://one.example/']);
    expect(sbRequests).toHaveLength(1);
  });

  it('logs only the outcome, the HTTP status and a match count: no URLs and no key', async () => {
    const { client, logs } = setup({ sb: (url) => flaggedFor(url) });
    await client.inspect(['https://one.example/']);
    expect(logs).toEqual([{ safeBrowsing: 'ok', httpStatus: 200, matchCount: 1 }]);
    const failing = setup({ sb: () => ({ status: 429 }) });
    await failing.client.inspect(['https://two.example/']);
    expect(failing.logs).toEqual([{ safeBrowsing: 'error', httpStatus: 429 }]);
    const none = setup({}, null);
    await none.client.inspect(['https://three.example/']);
    expect(none.logs).toEqual([{ safeBrowsing: 'skipped' }]);
    const text = JSON.stringify([logs, failing.logs, none.logs]);
    expect(text).not.toContain('example');
    expect(text).not.toContain('test-key');
  });
});
