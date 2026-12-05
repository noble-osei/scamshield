import { isIP, type LookupFunction } from 'node:net';
import { Agent, buildConnector, fetch as undiciFetch } from 'undici';
import { BlockedAddressError, createGuardedLookup, isPublicAddress } from './address';
import type { FetchFn } from './types';

/** No response from any host we call is allowed to be bigger than this, a backstop for every body. */
export const MAX_RESPONSE_BYTES = 1024 * 1024;

type Connector = ReturnType<typeof buildConnector>;

/**
 * Every new connection passes through here, whatever asked for it (a redirect hop, RDAP, a bootstrap
 * refresh). Node never calls `lookup` for a host that is already an IP literal, so the literal and the
 * port are checked here too. Hostnames are checked by the guarded lookup at connect time.
 */
export function createGuardedConnector(
  lookup: LookupFunction,
  /** Test seam: replaces undici's real connector so no socket is ever opened. */
  inner: Connector = buildConnector({ lookup, allowH2: false }),
): Connector {
  const connector: Connector = (options, callback) => {
    const host = options.hostname ?? options.host ?? '';
    const bare = host.startsWith('[') ? host.slice(1, -1) : host;
    const port = Number(options.port) || (options.protocol === 'https:' ? 443 : 80);
    if (port !== 80 && port !== 443) return callback(new BlockedAddressError(), null);
    if (isIP(bare) !== 0 && !isPublicAddress(bare))
      return callback(new BlockedAddressError(), null);
    return inner(options, callback);
  };
  return connector;
}

/**
 * A `fetch` whose every connection goes through the guarded connector, so a non public address, a
 * literal IP or a port other than 80 and 443 is refused at connect time. Redirects are the caller's
 * job: always pass `redirect: 'manual'`.
 */
export function createSafeFetch(options: { lookup?: LookupFunction } = {}): FetchFn {
  const dispatcher = new Agent({
    connect: createGuardedConnector(options.lookup ?? createGuardedLookup()),
    maxResponseSize: MAX_RESPONSE_BYTES,
    // No connection reuse across links: one short lived socket per request keeps state out of the picture.
    pipelining: 0,
    keepAliveTimeout: 1,
    keepAliveMaxTimeout: 1,
  });
  return (url, init) => undiciFetch(url, { ...init, dispatcher });
}
