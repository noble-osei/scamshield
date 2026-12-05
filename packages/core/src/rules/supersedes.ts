import type { Evidence } from '../schemas/assessment';
import type { RegionPack } from '../schemas/catalog';
import type { RuleHit } from '../types';

/** superseding indicator id → ids it replaces (docs/specs/p1-engine.md §3). */
export type SupersedesMap = ReadonlyMap<string, readonly string[]>;

export function buildSupersedesMap(region?: RegionPack): SupersedesMap {
  const map = new Map<string, readonly string[]>();
  for (const ind of region?.indicators ?? []) {
    if (ind.supersedes?.length) map.set(ind.id, ind.supersedes);
  }
  return map;
}

export interface SupersedeResult {
  hits: RuleHit[];
  /** Which hits were folded into which. */
  superseded: Array<{ id: string; by: string }>;
}

const unique = <T>(items: readonly T[], key: (t: T) => string): T[] => {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(key(i)) ? false : (seen.add(key(i)), true)));
};

/**
 * Apply `supersedes` to CONFIRMED hits: a confirmed superseding hit absorbs the confirmed hits it
 * replaces (their evidence and matches merge into it) and they leave scoring and flags. A hit
 * superseded by something that was not confirmed is kept.
 */
export function applySupersedes(
  confirmed: readonly RuleHit[],
  map: SupersedesMap,
): SupersedeResult {
  const present = new Set(confirmed.map((h) => h.indicatorId));
  const absorbedBy = new Map<string, string>();
  for (const hit of confirmed) {
    for (const id of map.get(hit.indicatorId) ?? []) {
      if (present.has(id) && id !== hit.indicatorId && !absorbedBy.has(id))
        absorbedBy.set(id, hit.indicatorId);
    }
  }

  const byId = new Map(confirmed.map((h) => [h.indicatorId, h]));
  const hits: RuleHit[] = [];
  for (const hit of confirmed) {
    if (absorbedBy.has(hit.indicatorId)) continue;
    const absorbed = [...absorbedBy.entries()]
      .filter(([, by]) => by === hit.indicatorId)
      .map(([id]) => byId.get(id))
      .filter((h): h is RuleHit => h !== undefined);
    if (absorbed.length === 0) {
      hits.push(hit);
      continue;
    }
    const all = [hit, ...absorbed];
    hits.push({
      ...hit,
      evidence: unique(
        all.flatMap((h) => h.evidence),
        (e: Evidence) => JSON.stringify(e),
      ),
      matchedKeywords: unique(
        all.flatMap((h) => h.matchedKeywords),
        (k) => k,
      ),
      matchedFeatures: unique(
        all.flatMap((h) => h.matchedFeatures),
        (f) => f,
      ),
    });
  }
  return { hits, superseded: [...absorbedBy.entries()].map(([id, by]) => ({ id, by })) };
}
