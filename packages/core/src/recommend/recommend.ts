import type { AssessmentRecommendation, ReportTo } from '../schemas/assessment';
import type { AssessmentCategory } from '../schemas/common';
import type {
  CatalogReportTo,
  CoreCatalog,
  CoreIndicator,
  RegionIndicator,
  RegionPack,
} from '../schemas/catalog';
import type { RuleHit } from '../types';

export interface Recommended {
  recommendations: AssessmentRecommendation[];
  reportTo: ReportTo[];
}

const URGENCY_ORDER: Record<AssessmentRecommendation['urgency'], number> = {
  now: 0,
  soon: 1,
  info: 2,
};

/** Catalog entry → Assessment shape. `for` and `extraSources` are catalog-only (project.md §7.3). */
function toReportTo(entry: CatalogReportTo): ReportTo {
  return {
    id: entry.id,
    name: entry.name,
    channels: entry.channels,
    sourceUrl: entry.sourceUrl,
    sourceType: entry.sourceType,
    ...(entry.tip ? { tip: entry.tip } : {}),
    ...(entry.note ? { note: entry.note } : {}),
  };
}

/**
 * Recommendations and reporting channels for the confirmed hits (docs/project.md §7.3).
 *
 * - An indicator's `recommendations` ids resolve to core recommendations (→ `recommendations`) or
 *   to region `reportTo` entries (→ `reportTo`). The id spaces are disjoint (integrity-checked).
 * - A region `reportTo` entry is also selected when its `for` includes `all`, the category of any
 *   confirmed indicator, or the assessment category.
 * - Recommendations are ordered now → soon → info; ties keep the order they were first reached
 *   (strongest hit first), and each id appears once. `reportTo` keeps the region pack's order.
 * - Official-list hits are not indicators and carry no recommendations.
 */
export function recommend(
  confirmed: readonly RuleHit[],
  category: AssessmentCategory | undefined,
  catalog: CoreCatalog,
  region?: RegionPack,
): Recommended {
  const indicators = new Map<string, CoreIndicator | RegionIndicator>(
    [...catalog.indicators, ...(region?.indicators ?? [])].map((i) => [i.id, i]),
  );
  const coreRecs = new Map(catalog.recommendations.map((r) => [r.id, r]));
  const channels = new Map((region?.reportTo ?? []).map((r) => [r.id, r]));

  // Strongest hits first, so their advice comes first within an urgency.
  const ordered = [...confirmed].sort((a, b) => b.weight - a.weight);

  const recs: AssessmentRecommendation[] = [];
  const seenRecs = new Set<string>();
  const selected = new Set<string>();
  const categories = new Set<string>();
  if (category) categories.add(category);

  for (const hit of ordered) {
    const indicator = indicators.get(hit.indicatorId);
    if (!indicator) continue;
    categories.add(indicator.category);
    for (const id of indicator.recommendations) {
      const rec = coreRecs.get(id);
      if (rec) {
        if (seenRecs.has(id)) continue;
        seenRecs.add(id);
        recs.push({ id: rec.id, title: rec.title, body: rec.body, urgency: rec.urgency });
      } else if (channels.has(id)) {
        selected.add(id);
      }
    }
  }

  for (const entry of region?.reportTo ?? []) {
    if (entry.for.some((f) => f === 'all' || categories.has(f))) selected.add(entry.id);
  }

  const reportTo = (region?.reportTo ?? []).filter((e) => selected.has(e.id)).map(toReportTo);
  const recommendations = recs
    .map((r, i) => ({ r, i }))
    .sort((a, b) => URGENCY_ORDER[a.r.urgency] - URGENCY_ORDER[b.r.urgency] || a.i - b.i)
    .map(({ r }) => r);

  return { recommendations, reportTo };
}
