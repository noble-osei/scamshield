/**
 * Network facts about one link. Matches `LinkNetworkInfo` in `@scamshield/core` (spec _root/0001,
 * core PR #48). Kept here until that lands on main, then this file re-exports core's type.
 */
export interface LinkNetworkInfo {
  /** The URL as submitted. */
  input: string;
  finalUrl?: string;
  hops: number;
  domainAgeDays?: number;
  safeBrowsing: 'flagged' | 'not-flagged' | 'unavailable';
}

export interface LinkIntelClient {
  inspect(urls: string[]): Promise<LinkNetworkInfo[]>;
}

/** The slice of `fetch` this module needs, so tests can inject a fake and no real network runs. */
export interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  redirect?: 'manual' | 'follow';
  signal?: AbortSignal;
}

export interface FetchResult {
  status: number;
  headers: { get(name: string): string | null };
  /** Never read for a submitted URL. Cancelled unread. */
  body: { cancel(): Promise<unknown> } | null;
  json(): Promise<unknown>;
}

export type FetchFn = (url: string, init?: FetchInit) => Promise<FetchResult>;
