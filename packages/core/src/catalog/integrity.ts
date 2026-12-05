import type { CoreCatalog, RegionPack } from '../schemas/catalog';

/**
 * Cross-file checks between the core catalog and region packs.
 * Returns human-readable problems; an empty array means the data is consistent.
 */
const SEVERITY_RANK = { low: 1, medium: 2, high: 3, critical: 4 } as const;

export function checkCatalogIntegrity(core: CoreCatalog, regions: readonly RegionPack[]): string[] {
  const problems: string[] = [];
  const coreById = new Map(core.indicators.map((i) => [i.id, i]));
  const indicatorIds = new Map<string, string>();
  const recSpace = new Map<string, string>();

  const claim = (map: Map<string, string>, kind: string, id: string, owner: string) => {
    const prior = map.get(id);
    if (prior) problems.push(`duplicate ${kind} id "${id}" in ${owner} and ${prior}`);
    else map.set(id, owner);
  };

  for (const i of core.indicators) claim(indicatorIds, 'indicator', i.id, 'core');
  for (const r of core.recommendations) claim(recSpace, 'recommendation/reportTo', r.id, 'core');

  const seenCodes = new Set<string>();
  for (const pack of regions) {
    if (seenCodes.has(pack.code)) problems.push(`duplicate region code "${pack.code}"`);
    seenCodes.add(pack.code);
    for (const i of pack.indicators) claim(indicatorIds, 'indicator', i.id, pack.code);
    for (const r of pack.reportTo) claim(recSpace, 'recommendation/reportTo', r.id, pack.code);
  }

  for (const pack of regions) {
    // A region indicator may reference core recommendation ids or this pack's reportTo ids.
    const allowed = new Set([
      ...core.recommendations.map((r) => r.id),
      ...pack.reportTo.map((r) => r.id),
    ]);
    for (const i of pack.indicators) {
      if (i.weight !== core.scoring.weights[i.severity]) {
        problems.push(
          `${pack.code}/${i.id}: weight ${i.weight} does not match scoring.weights.${i.severity} (${core.scoring.weights[i.severity]})`,
        );
      }
      for (const r of i.recommendations) {
        if (!allowed.has(r))
          problems.push(`${pack.code}/${i.id}: unknown recommendation id "${r}"`);
      }
      for (const sid of i.supersedes ?? []) {
        const target = coreById.get(sid);
        if (sid === i.id) problems.push(`${pack.code}/${i.id}: supersedes itself`);
        else if (!target) {
          problems.push(`${pack.code}/${i.id}: supersedes unknown core indicator "${sid}"`);
        } else if (SEVERITY_RANK[i.severity] < SEVERITY_RANK[target.severity]) {
          // A critical hit must never be dropped by a weaker one (spec §3).
          problems.push(
            `${pack.code}/${i.id}: severity ${i.severity} is lower than superseded ${sid} (${target.severity})`,
          );
        }
      }
    }
  }
  return problems;
}
