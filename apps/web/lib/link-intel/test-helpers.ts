import { vi } from 'vitest';
import type { FetchFn, FetchInit, FetchResult } from './types';

export interface FakeResponse {
  status: number;
  headers?: Record<string, string>;
  json?: unknown;
}

export interface FakeCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  redirect?: string;
  cancelled: () => boolean;
  /** True when the caller read the body as JSON. Never expected for a submitted URL. */
  jsonRead: () => boolean;
}

/** Builds a fake fetch from a handler. Records every call and whether its body was cancelled unread. */
export function createFakeFetch(
  handler: (call: FakeCall, init: FetchInit) => FakeResponse | Promise<FakeResponse>,
) {
  const calls: FakeCall[] = [];
  const fetch: FetchFn = vi.fn(async (url, init = {}) => {
    let cancelled = false;
    let jsonRead = false;
    const call: FakeCall = {
      url,
      method: init.method ?? 'GET',
      headers: init.headers ?? {},
      redirect: init.redirect,
      cancelled: () => cancelled,
      jsonRead: () => jsonRead,
    };
    calls.push(call);
    const res = await handler(call, init);
    const lower = Object.fromEntries(
      Object.entries(res.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    );
    const result: FetchResult = {
      status: res.status,
      headers: { get: (name) => lower[name.toLowerCase()] ?? null },
      body: {
        cancel: async () => {
          cancelled = true;
        },
      },
      json: async () => {
        jsonRead = true;
        return res.json;
      },
    };
    return result;
  });
  return { fetch, calls };
}

/** A promise that rejects when the request's signal aborts, like a real fetch would. */
export function hangUntilAborted(init: FetchInit): Promise<never> {
  return new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
}

export const redirect = (to: string, status = 302): FakeResponse => ({
  status,
  headers: { location: to },
});
export const ok: FakeResponse = { status: 200 };
