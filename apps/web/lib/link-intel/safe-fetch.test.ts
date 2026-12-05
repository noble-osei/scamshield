import type { LookupAddress } from 'node:dns';
import http from 'node:http';
import { Agent, fetch as undiciFetch } from 'undici';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlockedAddressError, createGuardedLookup } from './address';
import { createGuardedConnector, createSafeFetch } from './safe-fetch';

function fakeDns(table: Record<string, string>) {
  return vi.fn(
    (host: string, _opts: unknown, cb: (e: Error | null, a: LookupAddress[]) => void) => {
      const address = table[host];
      if (!address) return cb(new Error('ENOTFOUND'), []);
      cb(null, [{ address, family: address.includes(':') ? 6 : 4 }]);
    },
  );
}

/** True when the error, or anything in its cause chain, is our own refusal. */
function isBlocked(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 6; depth++) {
    if (
      e instanceof BlockedAddressError ||
      (e as { code?: string }).code === 'ESCAMSHIELD_BLOCKED_ADDRESS'
    ) {
      return true;
    }
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function localServer() {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url ?? '');
    res.writeHead(200).end('internal');
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { hits, port: (server.address() as { port: number }).port };
}

describe('createSafeFetch through the real undici client (AC-9)', () => {
  it('refuses a hostname that resolves to a non public address, with our own error', async () => {
    for (const [host, address] of [
      ['evil.test', '10.0.0.5'],
      ['metadata.test', '169.254.169.254'],
      ['loop.test', '127.0.0.1'],
      ['v6loop.test', '::1'],
      ['mapped.test', '::ffff:127.0.0.1'],
      ['cgnat.test', '100.64.0.1'],
    ] as const) {
      const dns = fakeDns({ [host]: address });
      const safeFetch = createSafeFetch({ lookup: createGuardedLookup(dns) });
      // Port 80, so the port rule passes and only the connect time address check can refuse.
      const err = await safeFetch(`http://${host}/`, {
        method: 'HEAD',
        redirect: 'manual',
        signal: AbortSignal.timeout(3000),
      }).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(isBlocked(err), `${host} -> ${address}`).toBe(true);
      expect(dns).toHaveBeenCalled();
    }
  });

  it('a literal private IP and an odd port never reach a real local server (control: an unguarded client does)', async () => {
    const { hits, port } = await localServer();

    // Positive control: this server IS reachable with an unguarded client, so the 0 below means something.
    const control = await undiciFetch(`http://127.0.0.1:${port}/control`, {
      dispatcher: new Agent(),
    });
    await control.body?.cancel();
    expect(hits).toEqual(['/control']);

    const safeFetch = createSafeFetch();
    for (const url of [
      `http://127.0.0.1:${port}/literal`,
      `http://[::1]:${port}/v6`,
      `http://localhost:${port}/name`,
    ]) {
      const err = await safeFetch(url, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(3000),
      }).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(isBlocked(err), url).toBe(true);
    }
    expect(hits).toEqual(['/control']);
  });
});

describe('createGuardedConnector (AC-9, no sockets)', () => {
  const connect = (options: Record<string, unknown>) => {
    const inner = vi.fn();
    const cb = vi.fn();
    const connector = createGuardedConnector(vi.fn() as never, inner as never);
    connector(options as never, cb as never);
    return { inner, cb };
  };

  it.each([
    ['literal loopback', { hostname: '127.0.0.1', protocol: 'http:', port: '80' }],
    ['literal metadata address', { hostname: '169.254.169.254', protocol: 'http:', port: '80' }],
    ['literal private address on https', { hostname: '10.0.0.5', protocol: 'https:', port: '443' }],
    ['bracketed IPv6 loopback', { hostname: '[::1]', protocol: 'http:', port: '80' }],
    ['IPv6 loopback', { hostname: '::1', protocol: 'http:', port: '80' }],
    ['IPv4 mapped loopback', { hostname: '::ffff:127.0.0.1', protocol: 'http:', port: '80' }],
    ['port 8080', { hostname: 'example.com', protocol: 'http:', port: '8080' }],
    ['port 22', { hostname: '93.184.216.34', protocol: 'https:', port: '22' }],
  ])('refuses %s before opening a connection', (_label, options) => {
    const { inner, cb } = connect(options);
    expect(inner).not.toHaveBeenCalled();
    expect(cb.mock.calls[0]![0]).toBeInstanceOf(BlockedAddressError);
  });

  it.each([
    ['a hostname on port 443', { hostname: 'example.com', protocol: 'https:', port: '443' }],
    ['a hostname with no explicit port', { hostname: 'example.com', protocol: 'http:', port: '' }],
    ['a public IPv4 literal', { hostname: '93.184.216.34', protocol: 'https:', port: '443' }],
    [
      'a public IPv6 literal',
      { hostname: '[2606:4700:4700::1111]', protocol: 'https:', port: 443 },
    ],
  ])('lets %s through to the real connector (positive control)', (_label, options) => {
    const { inner, cb } = connect(options);
    expect(inner).toHaveBeenCalledTimes(1);
    expect(cb).not.toHaveBeenCalled();
  });
});
