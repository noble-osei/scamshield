import type { Assessment } from '@scamshield/core';
import { STORAGE_KEYS } from './constants';

/**
 * What /check leaves for /result. On the way back out `assessment` is `unknown` until
 * `validateStored` (lib/check/validate.ts, which carries core's zod schema) has checked it, so the
 * schema stays out of the /check bundle.
 */
export type StoredImage = { dataUrl: string; width: number; height: number };
export type StoredResult = {
  content: string;
  assessment: Assessment;
  createdAt: string;
  /** The shrunk screenshot, kept in this tab only (spec web/0003, AC-8). */
  image?: StoredImage;
  /** A screenshot was checked but couldn't be kept, so /result says so. */
  imageOmitted?: true;
};
export type RawStoredResult = {
  content: string;
  assessment: unknown;
  createdAt: string;
  image?: unknown;
  imageOmitted?: boolean;
};

function parseRaw(value: unknown): RawStoredResult | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.content !== 'string' || typeof v.createdAt !== 'string') return null;
  if (typeof v.assessment !== 'object' || v.assessment === null) return null;
  return {
    content: v.content,
    assessment: v.assessment,
    createdAt: v.createdAt,
    ...(v.image !== undefined ? { image: v.image } : {}),
    ...(v.imageOmitted === true ? { imageOmitted: true } : {}),
  };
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

/**
 * Saves the result for /result. With a screenshot, a data URL can be too big for session storage
 * (AC-8): then the result is saved without it, flagged `imageOmitted`, so /result still shows and
 * says the screenshot was checked but isn't shown. The image never goes anywhere else.
 */
export function saveResult(
  content: string,
  assessment: Assessment,
  store: Store | null = session(),
  image?: StoredImage,
): void {
  const createdAt = new Date().toISOString();
  const full: StoredResult = { content, assessment, createdAt, ...(image ? { image } : {}) };
  memoryResult = full;
  try {
    store?.setItem(STORAGE_KEYS.result, JSON.stringify(full));
    return;
  } catch {
    // Blocked or full. Fall through.
  }
  if (image) {
    const slim: StoredResult = { content, assessment, createdAt, imageOmitted: true };
    memoryResult = slim;
    try {
      store?.setItem(STORAGE_KEYS.result, JSON.stringify(slim));
      return;
    } catch {
      // Still refused: the in memory copy serves this navigation.
    }
  }
  // Drop any older result so it can never be shown in place of this one.
  try {
    store?.removeItem(STORAGE_KEYS.result);
  } catch {
    // Readers prefer the newer in memory copy (see `latest`).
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

/** A hand off older than this is ignored: the visitor didn't just ask for it. */
export const HANDOFF_MAX_AGE_MS = 30_000;

/** Hero Check hands its text over here, with the time it was stored. Never put it in a URL. */
export function saveHandoff(text: string, store: Store | null = session(), now = Date.now()): void {
  try {
    store?.setItem(STORAGE_KEYS.handoff, JSON.stringify({ text, at: now }));
  } catch {
    // A failed write leaves any earlier hand off in place; drop it so /check never submits the
    // wrong text. The visitor just lands on an empty /check.
    clearHandoff(store);
  }
}

/** An empty hero submit clears any hand off left behind earlier. */
export function clearHandoff(store: Store | null = session()): void {
  try {
    store?.removeItem(STORAGE_KEYS.handoff);
  } catch {
    // Nothing to clear.
  }
}

/**
 * Reads the hand off and ALWAYS removes it, used or not, so it can never auto submit on a later
 * visit. Returns the text only when it is fresh (under 30 s old) and not blank.
 */
export function takeHandoff(store: Store | null = session(), now = Date.now()): string | null {
  let raw: string | null | undefined;
  try {
    raw = store?.getItem(STORAGE_KEYS.handoff);
    if (raw) store?.removeItem(STORAGE_KEYS.handoff);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { text?: unknown; at?: unknown };
    if (typeof v.text !== 'string' || !v.text.trim()) return null;
    if (typeof v.at !== 'number') return null;
    const age = now - v.at;
    return age >= 0 && age < HANDOFF_MAX_AGE_MS ? v.text : null;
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
