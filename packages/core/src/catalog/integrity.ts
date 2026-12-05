import type { CoreCatalog, RegionPack } from '../schemas/catalog';

/**
 * Cross-file checks between the core catalog and region packs.
 * Returns human-readable problems; an empty array means the data is consistent.
 */
export function checkCatalogIntegrity(core: CoreCatalog, regions: readonly RegionPack[]): string[] {
  const problems: string[] = [];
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
    }
  }
  return problems;
}
