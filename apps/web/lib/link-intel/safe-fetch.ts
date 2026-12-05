import type { LookupFunction } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import { createGuardedLookup } from './address';
import type { FetchFn } from './types';

/**
 * A `fetch` whose every connection goes through the guarded lookup, so a hostname that resolves to
 * a non public address is refused at connect time. Redirects are the caller's job (`redirect: 'manual'`).
 */
export function createSafeFetch(options: { lookup?: LookupFunction } = {}): FetchFn {
  const dispatcher = new Agent({
    connect: { lookup: options.lookup ?? createGuardedLookup() },
    // No connection reuse across links: one short lived socket per request keeps state out of the picture.
    pipelining: 0,
    keepAliveTimeout: 1,
    keepAliveMaxTimeout: 1,
  });
  return (url, init) => undiciFetch(url, { ...init, dispatcher });
}
