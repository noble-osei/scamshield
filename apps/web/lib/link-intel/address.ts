import { lookup as dnsLookup, type LookupAddress, type LookupAllOptions } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';

/** Raised when a hostname resolves to an address we refuse to connect to. Carries no URL. */
export class BlockedAddressError extends Error {
  readonly code = 'ESCAMSHIELD_BLOCKED_ADDRESS';
  constructor() {
    super('address is not public');
    this.name = 'BlockedAddressError';
  }
}

const refusedV4 = new BlockList();
const refusedV6 = new BlockList();

// IPv4 special use ranges (IANA registry). Everything here is "not a public internet address".
const IPV4: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link local, includes cloud metadata 169.254.169.254
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay (deprecated)
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, includes broadcast 255.255.255.255
];

// IPv6: only global unicast 2000::/3 can be public, minus its special use blocks. IPv4 mapped
// addresses (::ffff:a.b.c.d) fall under ::/3 and are refused whole: DNS never needs to return one.
// Two lists, because Node's BlockList would check an IPv4 address against IPv6 rules too.
const IPV6: readonly (readonly [string, number])[] = [
  ['::', 3], // ::, ::1, and everything below 2000::
  ['4000::', 2],
  ['8000::', 1], // everything above 3fff:ffff::, which covers fc00::/7, fe80::/10, ff00::/8
  ['2001::', 23], // IETF protocol assignments, Teredo
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['3fff::', 20], // documentation
];

for (const [net, prefix] of IPV4) refusedV4.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of IPV6) refusedV6.addSubnet(net, prefix, 'ipv6');

/** True only for a literal IPv4 or IPv6 address that is a public internet address. */
export function isPublicAddress(address: string): boolean {
  const bare = address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address;
  const unzoned = bare.split('%')[0] ?? '';
  const family = isIP(unzoned);
  if (family === 0) return false;
  return family === 4 ? !refusedV4.check(unzoned, 'ipv4') : !refusedV6.check(unzoned, 'ipv6');
}

type InnerLookup = (
  hostname: string,
  options: LookupAllOptions,
  callback: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

/**
 * Wraps a DNS lookup so that EVERY address it returns must be public, checked at connect time.
 * Checking the hostname first and connecting later would leave a DNS rebinding gap.
 */
export function createGuardedLookup(inner: InnerLookup = dnsLookup as InnerLookup): LookupFunction {
  return (hostname, options, callback) => {
    inner(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, '', 4);
      if (addresses.length === 0 || addresses.some((a) => !isPublicAddress(a.address))) {
        return callback(new BlockedAddressError(), '', 4);
      }
      if (options.all) {
        // Node's types for the `all` form differ from the single address form; both are valid at runtime.
        return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses);
      }
      const first = addresses[0]!;
      return callback(null, first.address, first.family);
    });
  };
}
