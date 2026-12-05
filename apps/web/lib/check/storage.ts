import type { Assessment } from '@scamshield/core';
import { STORAGE_KEYS } from './constants';

/**
 * What /check leaves for /result. On the way back out `assessment` is `unknown` until
 * `validateStored` (lib/check/validate.ts, which carries core's zod schema) has checked it, so the
 * schema stays out of the /check bundle.
 */
export type StoredResult = { content: string; assessment: Assessment; createdAt: string };
export type RawStoredResult = { content: string; assessment: unknown; createdAt: string };

function parseRaw(value: unknown): RawStoredResult | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.content !== 'string' || typeof v.createdAt !== 'string') return null;
  if (typeof v.assessment !== 'object' || v.assessment === null) return null;
  return { content: v.content, assessment: v.assessment, createdAt: v.createdAt };
}

/** Used when session storage is blocked or full: survives the in-tab navigation only. */
let memoryResult: RawStoredResult | null = null;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function session(): Store | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveResult(
  content: string,
  assessment: Assessment,
  store: Store | null = session(),
): void {
  const value: StoredResult = { content, assessment, createdAt: new Date().toISOString() };
  memoryResult = value;
  try {
    store?.setItem(STORAGE_KEYS.result, JSON.stringify(value));
  } catch {
    // Blocked or full: the module level copy above serves this navigation. Drop any older result
    // so it can never be shown in place of this one.
    try {
      store?.removeItem(STORAGE_KEYS.result);
    } catch {
      // Readers prefer the newer in memory copy (see `latest`).
    }
  }
}

/** The most recent write wins: the in memory copy beats a stored one that is older. */
function latest(stored: RawStoredResult | null): RawStoredResult | null {
  if (memoryResult && (!stored || memoryResult.createdAt >= stored.createdAt)) return memoryResult;
  return stored;
}

/** Anything missing or not shaped like a stored result is treated as "no result" (AC-13). */
export function loadResult(store: Store | null = session()): RawStoredResult | null {
  let stored: RawStoredResult | null = null;
  try {
    const raw = store?.getItem(STORAGE_KEYS.result);
    if (raw) stored = parseRaw(JSON.parse(raw));
  } catch {
    stored = null;
  }
  return latest(stored);
}

let snapshotRaw: string | null | undefined;
let snapshotValue: RawStoredResult | null = null;

/**
 * Stable snapshot for `useSyncExternalStore`: the same object is returned until the stored string
 * changes, so React doesn't re-render in a loop. Equivalent to `loadResult()` otherwise.
 */
export function getResultSnapshot(store: Store | null = session()): RawStoredResult | null {
  let raw: string | null = null;
  try {
    raw = store?.getItem(STORAGE_KEYS.result) ?? null;
  } catch {
    raw = null;
  }
  if (raw === null) return latest(null);
  if (raw !== snapshotRaw) {
    snapshotRaw = raw;
    try {
      snapshotValue = parseRaw(JSON.parse(raw));
    } catch {
      snapshotValue = null;
    }
  }
  return latest(snapshotValue);
}

export function clearResult(store: Store | null = session()): void {
  memoryResult = null;
  try {
    store?.removeItem(STORAGE_KEYS.result);
  } catch {
    // Nothing to clear.
  }
}

/** Hero Check hands its text over here. Never put it in a URL. */
export function saveHandoff(text: string, store: Store | null = session()): void {
  try {
    store?.setItem(STORAGE_KEYS.handoff, JSON.stringify({ text }));
  } catch {
    // If storage is blocked the visitor just lands on an empty /check.
  }
}

/** Reads and clears the hand off so a refresh doesn't re-run the check. */
export function takeHandoff(store: Store | null = session()): string | null {
  try {
    const raw = store?.getItem(STORAGE_KEYS.handoff);
    if (!raw) return null;
    store?.removeItem(STORAGE_KEYS.handoff);
    const text = (JSON.parse(raw) as { text?: unknown }).text;
    return typeof text === 'string' && text.trim() ? text : null;
  } catch {
    return null;
  }
}

function local(): Store | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadSavedRegion(store: Store | null = local()): string | null {
  try {
    return store?.getItem(STORAGE_KEYS.region) ?? null;
  } catch {
    return null;
  }
}

export function saveRegion(code: string, store: Store | null = local()): void {
  try {
    store?.setItem(STORAGE_KEYS.region, code);
  } catch {
    // The choice just won't persist.
  }
}
