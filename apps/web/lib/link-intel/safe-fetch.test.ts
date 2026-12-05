import type { LookupAddress } from 'node:dns';
import { describe, expect, it, vi } from 'vitest';
import { createGuardedLookup } from './address';
import { createSafeFetch } from './safe-fetch';

// These use the REAL undici fetch with a FAKE DNS answer that is never public, so the connect time
// check refuses before any socket is opened. No network is used.
function fakeDns(table: Record<string, string>) {
  return vi.fn(
    (host: string, _opts: unknown, cb: (e: Error | null, a: LookupAddress[]) => void) => {
      const address = table[host];
      if (!address) return cb(new Error('ENOTFOUND'), []);
      cb(null, [{ address, family: address.includes(':') ? 6 : 4 }]);
    },
  );
}

describe('createSafeFetch (AC-9, connect time check through the real client)', () => {
  it.each([
    ['evil.test', '10.0.0.5'],
    ['metadata.test', '169.254.169.254'],
    ['loop.test', '127.0.0.1'],
    ['v6loop.test', '::1'],
    ['mapped.test', '::ffff:127.0.0.1'],
    ['cgnat.test', '100.64.0.1'],
  ])('refuses %s resolving to %s', async (host, address) => {
    const dns = fakeDns({ [host]: address });
    const safeFetch = createSafeFetch({ lookup: createGuardedLookup(dns) });
    await expect(
      safeFetch(`http://${host}/`, {
        method: 'HEAD',
        redirect: 'manual',
        signal: AbortSignal.timeout(2000),
      }),
    ).rejects.toThrow();
    expect(dns).toHaveBeenCalled();
  });
});
