import type { LookupAddress } from 'node:dns';
import { describe, expect, it, vi } from 'vitest';
import { BlockedAddressError, createGuardedLookup, isPublicAddress } from './address';

describe('isPublicAddress (AC-9)', () => {
  it.each([
    '8.8.8.8',
    '1.1.1.1',
    '93.184.216.34',
    '172.15.255.255',
    '172.32.0.0',
    '100.63.255.255',
    '100.128.0.0',
    '169.253.255.255',
    '2606:4700:4700::1111',
    '2001:4860:4860::8888',
    '[2606:4700:4700::1111]',
  ])('allows the public address %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });

  it.each([
    ['cloud metadata', '169.254.169.254'],
    ['loopback', '127.0.0.1'],
    ['loopback high', '127.255.255.254'],
    ['this network', '0.0.0.0'],
    ['private 10/8', '10.0.0.5'],
    ['private 172.16/12 start', '172.16.0.1'],
    ['private 172.16/12 end', '172.31.255.255'],
    ['private 192.168/16', '192.168.1.1'],
    ['CGNAT start', '100.64.0.1'],
    ['CGNAT end', '100.127.255.255'],
    ['link local', '169.254.0.1'],
    ['multicast', '224.0.0.1'],
    ['reserved', '240.0.0.1'],
    ['broadcast', '255.255.255.255'],
    ['documentation 192.0.2/24', '192.0.2.1'],
    ['documentation 198.51.100/24', '198.51.100.7'],
    ['documentation 203.0.113/24', '203.0.113.9'],
    ['benchmarking', '198.18.0.1'],
    ['IPv6 loopback', '::1'],
    ['IPv6 loopback bracketed', '[::1]'],
    ['IPv6 loopback long form', '0:0:0:0:0:0:0:1'],
    ['IPv6 unspecified', '::'],
    ['IPv6 link local', 'fe80::1'],
    ['IPv6 link local with zone', 'fe80::1%eth0'],
    ['IPv6 unique local fc00', 'fc00::1'],
    ['IPv6 unique local fd', 'fd12:3456::1'],
    ['IPv6 multicast', 'ff02::1'],
    ['IPv6 documentation', '2001:db8::1'],
    ['IPv6 6to4', '2002:7f00:1::1'],
    ['IPv6 Teredo', '2001:0:4136:e378::1'],
    ['IPv6 NAT64', '64:ff9b::7f00:1'],
    ['IPv4 mapped public (refused whole)', '::ffff:8.8.8.8'],
    ['IPv4 mapped loopback', '::ffff:127.0.0.1'],
    ['IPv4 mapped loopback hex', '::ffff:7f00:1'],
    ['IPv4 mapped private', '::ffff:10.0.0.1'],
    ['IPv4 mapped metadata', '::ffff:169.254.169.254'],
    ['not an address', 'not-an-ip'],
    ['empty', ''],
    ['hostname', 'example.com'],
  ])('refuses %s (%s)', (_label, ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });
});

describe('createGuardedLookup (AC-9)', () => {
  const answer =
    (...addresses: string[]) =>
    (_host: string, _opts: unknown, cb: (e: null, a: LookupAddress[]) => void) =>
      cb(
        null,
        addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
      );

  function run(
    lookup: ReturnType<typeof createGuardedLookup>,
    options: { all?: boolean } = {},
  ): Promise<{ err: Error | null; result: unknown }> {
    return new Promise((resolve) => {
      (
        lookup as unknown as (
          h: string,
          o: object,
          cb: (e: Error | null, r: unknown) => void,
        ) => void
      )('host.test', options, (err, result) => resolve({ err, result }));
    });
  }

  it('returns a public answer in the single address form', async () => {
    const { err, result } = await run(createGuardedLookup(answer('93.184.216.34')));
    expect(err).toBeNull();
    expect(result).toBe('93.184.216.34');
  });

  it('returns every address when the caller asked for all of them', async () => {
    const { err, result } = await run(
      createGuardedLookup(answer('93.184.216.34', '2606:4700::1111')),
      {
        all: true,
      },
    );
    expect(err).toBeNull();
    expect(result).toEqual([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:4700::1111', family: 6 },
    ]);
  });

  it.each(['10.0.0.5', '169.254.169.254', '127.0.0.1', '::1', '::ffff:10.0.0.1', 'fd00::1'])(
    'refuses a host that resolves to %s',
    async (address) => {
      const { err } = await run(createGuardedLookup(answer(address)));
      expect(err).toBeInstanceOf(BlockedAddressError);
    },
  );

  it('refuses when ANY answer is private, even if another is public (DNS rebinding trick)', async () => {
    const { err } = await run(createGuardedLookup(answer('93.184.216.34', '10.0.0.5')), {
      all: true,
    });
    expect(err).toBeInstanceOf(BlockedAddressError);
  });

  it('refuses an empty answer', async () => {
    const { err } = await run(createGuardedLookup(answer()));
    expect(err).toBeInstanceOf(BlockedAddressError);
  });

  it('passes a DNS error through', async () => {
    const failing = vi.fn((_h: string, _o: unknown, cb: (e: Error, a: LookupAddress[]) => void) =>
      cb(new Error('ENOTFOUND'), []),
    );
    const { err } = await run(createGuardedLookup(failing));
    expect(err?.message).toBe('ENOTFOUND');
  });

  it('asks the resolver for all answers so every one is checked', async () => {
    const inner = vi.fn(answer('93.184.216.34'));
    await run(createGuardedLookup(inner));
    expect(inner.mock.calls[0]![1]).toMatchObject({ all: true });
  });
});
