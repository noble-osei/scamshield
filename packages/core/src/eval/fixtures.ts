import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { EvalUsageError } from './guard';
import type { EvalItem } from './schema';

/** Repo-relative-to-data/eval folder that holds the synthetic fixture PNGs. */
export const FIXTURE_IMAGE_DIR = 'images';

export const sha256Hex = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

const normalize = (path: string): string => posix.normalize(path.replaceAll('\\', '/'));

/**
 * The synthetic fixtures: image path (relative to data/eval/) → the sha256 their JSONL record
 * stores. Built only from the shipped `synthetic-screenshots-*.jsonl` lines, so a path is a fixture
 * only if one of those lines names it. A fixture record without a hash is itself an error.
 */
export function fixtureHashes(fixtureItems: readonly EvalItem[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of fixtureItems) {
    if (item.image === undefined) continue;
    const path = normalize(item.image);
    if (item.source !== 'synthetic' || !path.startsWith(`${FIXTURE_IMAGE_DIR}/`))
      throw new EvalUsageError(
        `${item.id}: a fixture record must be synthetic and under ${FIXTURE_IMAGE_DIR}/`,
      );
    if (item.imageSha256 === undefined)
      throw new EvalUsageError(
        `${item.id}: fixture record has no imageSha256 (re-run render:screenshots)`,
      );
    map.set(path, item.imageSha256);
  }
  return map;
}

export interface PreflightDeps {
  fixtures: ReadonlyMap<string, string>;
  /** Reads the bytes of an image path relative to data/eval/ (after the containment check). */
  read: (path: string) => Uint8Array;
  /**
   * Resolves symlinks for a path relative to data/eval/ and returns it relative to data/eval/'s
   * real path, or undefined if it resolves outside the fixture folder.
   */
  contained: (path: string) => boolean;
  /** Holdout: say nothing about which item or path failed. */
  withhold?: boolean;
}

/**
 * Run before any live image upload (privacy, AGENTS.md: strip screenshot metadata; core has no
 * image library, so only our own synthetic fixtures may be sent). Refuses an image that is not
 * named by a shipped fixture record, resolves outside data/eval/images/, or whose bytes do not
 * match the stored sha256 (a render that was interrupted, or an edited PNG). Throws EvalUsageError.
 */
export function preflightImages(items: readonly EvalItem[], deps: PreflightDeps): void {
  const refuse = (message: string): never => {
    throw new EvalUsageError(
      deps.withhold ? 'A screenshot was refused (details withheld by design).' : message,
    );
  };
  for (const item of items) {
    if (item.image === undefined) continue;
    const path = normalize(item.image);
    const expected = deps.fixtures.get(path);
    // The loader reads `item.image` as written, so it must be exactly the path checked here
    // (a backslash or `..` spelling would be a different file on POSIX).
    if (path !== item.image || expected === undefined || !deps.contained(path))
      refuse(
        `${item.id}: ${item.image} is not one of the synthetic fixtures in data/eval/${FIXTURE_IMAGE_DIR}/. ` +
          'Live image eval only uploads our own synthetic screenshots (no metadata stripping in core).',
      );
    const actual = sha256Hex(deps.read(path));
    if (actual !== expected || (item.imageSha256 !== undefined && item.imageSha256 !== actual))
      refuse(
        `${item.id}: ${item.image} does not match its stored sha256 (fixture PNGs and their regions are out of step). ` +
          'Re-run `pnpm --filter @scamshield/core render:screenshots` and commit both.',
      );
  }
}
