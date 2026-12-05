import type { CoreCatalog, RegionPack } from '../schemas/catalog';

/** indicatorId -> llmHint for every indicator in the catalog (and the region pack, if any). */
export function buildLlmHints(catalog: CoreCatalog, region?: RegionPack): Record<string, string> {
  const hints: Record<string, string> = {};
  for (const i of [...catalog.indicators, ...(region?.indicators ?? [])]) {
    if (i.llmHint) hints[i.id] = i.llmHint;
  }
  return hints;
}
