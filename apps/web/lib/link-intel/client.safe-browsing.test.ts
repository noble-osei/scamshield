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
  const fake = createFakeFetch(async (call, init) => {
    if (isSb(call)) {
      const url = (
        JSON.parse(String(init.body)) as { threatInfo: { threatEntries: { url: string }[] } }
      ).threatInfo.threatEntries[0]!.url;
      sbUrls.push(url);
      return h.sb ? h.sb(url, call, init) : { status: 200, json: {} };
    }
    if (isRdap(call)) return { status: 404 };
    return h.web ? h.web(call) : ok;
  });
  const client = createLinkIntelClient({
    fetch: fake.fetch,
    now: () => Date.now(),
    safeBrowsingKey: () => key ?? undefined,
  });
  return { ...fake, client, sbUrls, sbRequests };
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

  it('a refused redirect target is still looked up at Google, never visited', async () => {
    const { client, calls, sbUrls } = setup({
      web: (call) => (call.url === SB_URL ? redirect('http://169.254.169.254/latest', 302) : ok),
      sb: (url) =>
        url.startsWith('http://169.254.169.254') ? flaggedFor(url) : { status: 200, json: {} },
    });
    const [info] = await client.inspect([SB_URL]);
    expect(info?.safeBrowsing).toBe('flagged');
    expect(sbUrls).toContain('http://169.254.169.254/latest');
    expect(calls.filter((c) => !isSb(c) && c.url.includes('169.254'))).toHaveLength(0);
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

  it('a slow Safe Browsing answer cannot hold the response past the 3.5 s deadline', async () => {
    vi.useFakeTimers();
    const { client } = setup({
      web: toLanding,
      sb: (_url, _call, init) => hangUntilAborted(init),
    });
    const p = client.inspect([SB_URL]);
    await vi.advanceTimersByTimeAsync(INSPECT_BUDGET_MS + 10);
    const [info] = await p;
    expect(info).toMatchObject({ input: SB_URL, finalUrl: LANDING, safeBrowsing: 'unavailable' });
  });
});
