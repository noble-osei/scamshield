import { describe, expect, it, vi } from 'vitest';
import snapshot from './rdap-bootstrap.json';
import {
  AGE_CACHE_MS,
  BOOTSTRAP_URL,
  RDAP_TIMEOUT_MS,
  createRdapClient,
  registrableDomain,
} from './rdap';
import { createFakeFetch, hangUntilAborted } from './test-helpers';

const DAY = 24 * 60 * 60 * 1000;
// Within a day of the committed snapshot's publication, so no bootstrap refresh runs unless a test wants one.
const PUBLISHED = Date.parse(snapshot.publication);
const NOW = PUBLISHED + 60 * 60 * 1000;
const registeredDaysAgo = (days: number, now = NOW) => ({
  status: 200,
  json: {
    events: [{ eventAction: 'registration', eventDate: new Date(now - days * DAY).toISOString() }],
  },
});

describe('the committed bootstrap snapshot (AC-10)', () => {
  it('has com and org servers but none for gh or io', () => {
    const tlds = new Set(snapshot.services.flatMap(([t]) => t));
    expect(tlds.has('com')).toBe(true);
    expect(tlds.has('org')).toBe(true);
    expect(tlds.has('gh')).toBe(false);
    expect(tlds.has('io')).toBe(false);
  });
});

describe('registrableDomain', () => {
  it.each([
    ['www.paypal.com', 'paypal.com'],
    ['a.b.example.co.uk', 'example.co.uk'],
    ['momo.mtn.com.gh', 'mtn.com.gh'],
    ['bit.ly', 'bit.ly'],
  ])('%s gives %s', (host, expected) => {
    expect(registrableDomain(host)).toBe(expected);
  });

  it('gives undefined for an IP address and for a bare suffix', () => {
    expect(registrableDomain('93.184.216.34')).toBeUndefined();
    expect(registrableDomain('com')).toBeUndefined();
  });
});

describe('createRdapClient.ageDays (AC-10)', () => {
  it('gives the days since the registration event, using the bootstrap server for the TLD', async () => {
    const { fetch, calls } = createFakeFetch(() => registeredDaysAgo(10));
    const rdap = createRdapClient({ fetch, now: () => NOW });
    expect(await rdap.ageDays('example.com')).toBe(10);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toMatch(/^https:\/\/.+\/domain\/example\.com$/);
  });

  it.each(['gh', 'io'])('gives undefined for .%s without making any request', async (tld) => {
    const { fetch, calls } = createFakeFetch(() => registeredDaysAgo(10));
    const rdap = createRdapClient({ fetch, now: () => NOW });
    expect(await rdap.ageDays(`example.${tld}`)).toBeUndefined();
    expect(await rdap.ageDays('mtn.com.gh')).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it.each([404, 429, 500])('gives undefined for a %s', async (status) => {
    const { fetch } = createFakeFetch(() => ({ status }));
    expect(
      await createRdapClient({ fetch, now: () => NOW }).ageDays('example.com'),
    ).toBeUndefined();
  });

  it('gives undefined when the request throws', async () => {
    const { fetch } = createFakeFetch(() => {
      throw new Error('ECONNRESET');
    });
    expect(
      await createRdapClient({ fetch, now: () => NOW }).ageDays('example.com'),
    ).toBeUndefined();
  });

  it('gives undefined after the 1.5 s timeout', async () => {
    vi.useFakeTimers();
    try {
      const { fetch } = createFakeFetch((_call, init) => hangUntilAborted(init));
      const rdap = createRdapClient({ fetch, now: () => NOW });
      const age = rdap.ageDays('example.com');
      await vi.advanceTimersByTimeAsync(RDAP_TIMEOUT_MS);
      expect(await age).toBeUndefined();
      expect(RDAP_TIMEOUT_MS).toBe(1500);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['no events', { events: [] }],
    ['no events field', {}],
    [
      'no registration event',
      { events: [{ eventAction: 'expiration', eventDate: '2030-01-01T00:00:00Z' }] },
    ],
    ['a registration event with no date', { events: [{ eventAction: 'registration' }] }],
    [
      'an unparsable date',
      { events: [{ eventAction: 'registration', eventDate: 'yesterday-ish' }] },
    ],
    ['a body that is not an object', 'oops'],
  ])('gives undefined for %s', async (_label, json) => {
    const { fetch } = createFakeFetch(() => ({ status: 200, json }));
    expect(
      await createRdapClient({ fetch, now: () => NOW }).ageDays('example.com'),
    ).toBeUndefined();
  });

  it('never reports a negative age for a future date', async () => {
    const { fetch } = createFakeFetch(() => registeredDaysAgo(-5));
    expect(await createRdapClient({ fetch, now: () => NOW }).ageDays('example.com')).toBe(0);
  });

  it('caches a known age for 24 hours, then asks again', async () => {
    let now = NOW;
    const { fetch, calls } = createFakeFetch(() => registeredDaysAgo(10, now));
    const rdap = createRdapClient({ fetch, now: () => now });
    await rdap.ageDays('example.com');
    await rdap.ageDays('Example.COM');
    expect(calls).toHaveLength(1);
    now += AGE_CACHE_MS + 1;
    await rdap.settled();
    await rdap.ageDays('example.com');
    expect(calls.filter((c) => c.url.includes('/domain/'))).toHaveLength(2);
  });

  it('does not cache an unknown age', async () => {
    const { fetch, calls } = createFakeFetch(() => ({ status: 404 }));
    const rdap = createRdapClient({ fetch, now: () => NOW });
    await rdap.ageDays('example.com');
    await rdap.ageDays('example.com');
    expect(calls).toHaveLength(2);
  });
});

describe('RDAP safety (AC-9, AC-10)', () => {
  it.each([301, 302, 307, 308])(
    'never follows a %s: it gives no age and asks for manual redirects',
    async (status) => {
      const { fetch, calls } = createFakeFetch(() => ({
        status,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      }));
      const rdap = createRdapClient({ fetch, now: () => NOW });
      expect(await rdap.ageDays('example.com')).toBeUndefined();
      expect(calls).toHaveLength(1);
      expect(calls[0]!.redirect).toBe('manual');
    },
  );

  it('skips a TLD whose only server is plain http (.kg, .mg)', async () => {
    const { fetch, calls } = createFakeFetch(() => registeredDaysAgo(3));
    const rdap = createRdapClient({ fetch, now: () => NOW });
    expect(await rdap.ageDays('example.kg')).toBeUndefined();
    expect(await rdap.ageDays('example.mg')).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it('does not query a response bigger than the cap', async () => {
    const { fetch } = createFakeFetch(() => ({
      status: 200,
      headers: { 'content-length': String(10 * 1024 * 1024) },
      json: {
        events: [{ eventAction: 'registration', eventDate: new Date(NOW - DAY).toISOString() }],
      },
    }));
    expect(
      await createRdapClient({ fetch, now: () => NOW }).ageDays('example.com'),
    ).toBeUndefined();
  });
});

describe('bootstrap refresh (AC-10)', () => {
  const stale = PUBLISHED + 25 * 60 * 60 * 1000;
  const newBootstrap = {
    publication: '2026-12-05T00:00:00Z',
    services: [[['test'], ['https://rdap.test/']]],
  };

  it('does not refresh while the snapshot is under a day old', async () => {
    const { fetch, calls } = createFakeFetch(() => registeredDaysAgo(3));
    const rdap = createRdapClient({ fetch, now: () => NOW });
    await rdap.ageDays('example.com');
    await rdap.settled();
    expect(calls.some((c) => c.url === BOOTSTRAP_URL)).toBe(false);
  });

  it('refreshes once from IANA when stale, then uses the new servers', async () => {
    const { fetch, calls } = createFakeFetch(({ url }) =>
      url === BOOTSTRAP_URL ? { status: 200, json: newBootstrap } : registeredDaysAgo(3, stale),
    );
    const rdap = createRdapClient({ fetch, now: () => stale });
    await rdap.ageDays('example.com');
    await rdap.settled();
    expect(await rdap.ageDays('example.test')).toBe(3);
    expect(calls.some((c) => c.url === 'https://rdap.test/domain/example.test')).toBe(true);
    expect(calls.filter((c) => c.url === BOOTSTRAP_URL)).toHaveLength(1);
  });

  it.each([
    ['an http base', 'http://rdap.test/'],
    ['an IP literal base', 'https://127.0.0.1/'],
    ['the metadata address', 'https://169.254.169.254/'],
    ['an IPv6 literal base', 'https://[::1]/'],
    ['a base with credentials', 'https://user:pw@rdap.test/'],
    ['a base on another port', 'https://rdap.test:8443/'],
  ])('ignores a refreshed bootstrap entry with %s', async (_label, base) => {
    const poisoned = { publication: '2026-12-05T00:00:00Z', services: [[['test'], [base]]] };
    const { fetch, calls } = createFakeFetch(({ url }) =>
      url === BOOTSTRAP_URL ? { status: 200, json: poisoned } : registeredDaysAgo(3, stale),
    );
    const rdap = createRdapClient({ fetch, now: () => stale });
    await rdap.ageDays('example.com');
    await rdap.settled();
    expect(await rdap.ageDays('example.test')).toBeUndefined();
    expect(calls.some((c) => c.url.includes('example.test'))).toBe(false);
    expect(calls.find((c) => c.url === BOOTSTRAP_URL)!.redirect).toBe('manual');
  });

  it('refreshes at most once a day, even when the refresh fails', async () => {
    const { fetch, calls } = createFakeFetch(({ url }) =>
      url === BOOTSTRAP_URL ? { status: 500 } : registeredDaysAgo(3, stale),
    );
    const rdap = createRdapClient({ fetch, now: () => stale });
    await rdap.ageDays('example.com');
    await rdap.settled();
    await rdap.ageDays('example.net');
    await rdap.settled();
    expect(calls.filter((c) => c.url === BOOTSTRAP_URL)).toHaveLength(1);
  });

  it.each([
    ['an HTTP error', () => ({ status: 503 })],
    ['garbage', () => ({ status: 200, json: { nope: true } })],
    ['an empty list', () => ({ status: 200, json: { services: [] } })],
    [
      'a thrown error',
      () => {
        throw new Error('ENETUNREACH');
      },
    ],
  ])('keeps the committed snapshot after %s', async (_label, refresh) => {
    const { fetch, calls } = createFakeFetch(({ url }) =>
      url === BOOTSTRAP_URL ? refresh() : registeredDaysAgo(7, stale),
    );
    const rdap = createRdapClient({ fetch, now: () => stale });
    await rdap.ageDays('example.com');
    await rdap.settled();
    expect(await rdap.ageDays('example.org')).toBe(7);
    expect(calls.some((c) => c.url.includes('/domain/example.org'))).toBe(true);
  });
});
