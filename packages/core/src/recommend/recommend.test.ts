/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadCoreCatalog, loadRegionPack } from '../catalog/loaders';
import type { RuleHit } from '../types';
import { recommend } from './recommend';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (rel: string): unknown => JSON.parse(readFileSync(join(root, rel), 'utf8'));
const core = loadCoreCatalog(read('data/indicators/core.json'));
const gh = loadRegionPack(read('data/regions/gh.json'));
if (!core.ok || !gh.ok) throw new Error('shipped data does not validate');
const catalog = core.data;
const region = gh.data;

function hit(id: string, weight = 4): RuleHit {
  return {
    indicatorId: id,
    severity: weight >= 10 ? 'critical' : 'high',
    weight,
    source: 'rule',
    evidence: [{ kind: 'text', quote: 'x', start: 0, end: 1 }],
    matchedKeywords: [],
    matchedFeatures: [],
  };
}

describe('recommend', () => {
  it('returns core recommendations for the confirmed indicator, ordered now → soon → info', () => {
    const { recommendations } = recommend([hit('credential-request', 10)], 'message', catalog);
    const wanted = catalog.indicators.find((i) => i.id === 'credential-request')?.recommendations;
    const ids = recommendations.map((r) => r.id);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(wanted).toContain(id);
    const rank = { now: 0, soon: 1, info: 2 } as const;
    const urgencies = recommendations.map((r) => rank[r.urgency]);
    expect(urgencies).toEqual([...urgencies].sort((a, b) => a - b));
  });

  it('lists each recommendation once even when several hits share it', () => {
    const ids = recommend(
      [hit('credential-request', 10), hit('urgency-pressure')],
      'message',
      catalog,
    ).recommendations.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('sends region reportTo ids referenced by an indicator to reportTo, not recommendations', () => {
    const ind = region.indicators.find((i) =>
      i.recommendations.some((r) => region.reportTo.some((t) => t.id === r)),
    );
    if (!ind) throw new Error('fixture assumption: a region indicator references a reportTo id');
    const out = recommend([hit(ind.id)], undefined, catalog, region);
    const referenced = ind.recommendations.filter((r) => region.reportTo.some((t) => t.id === r));
    for (const id of referenced) {
      expect(out.reportTo.map((r) => r.id)).toContain(id);
      expect(out.recommendations.map((r) => r.id)).not.toContain(id);
    }
  });

  it('selects reportTo entries marked for "all"', () => {
    const ids = recommend([], undefined, catalog, region).reportTo.map((r) => r.id);
    expect(ids).toContain('gh-csa-report');
    expect(ids).not.toContain('gh-sec-verify');
  });

  it('selects an entry by assessment category (investment, job)', () => {
    expect(recommend([], 'investment', catalog, region).reportTo.map((r) => r.id)).toContain(
      'gh-sec-verify',
    );
    expect(recommend([], 'job', catalog, region).reportTo.map((r) => r.id)).toContain(
      'gh-verify-gaf',
    );
  });

  it('selects an entry by the category of a confirmed indicator', () => {
    const ids = recommend([hit('credential-request', 10)], undefined, catalog, region).reportTo.map(
      (r) => r.id,
    );
    expect(ids).toContain('gh-momo-report'); // for: payment, credentials
  });

  it('keeps region order and strips catalog-only fields', () => {
    const out = recommend([], 'investment', catalog, region).reportTo;
    const order = region.reportTo.map((r) => r.id).filter((id) => out.some((o) => o.id === id));
    expect(out.map((r) => r.id)).toEqual(order);
    for (const r of out) {
      expect(r).not.toHaveProperty('for');
      expect(r).not.toHaveProperty('extraSources');
      expect(r.sourceUrl).toMatch(/^https:/);
    }
  });

  it('keeps the sourceType so the UI can show "Reported by <source>"', () => {
    const gov = recommend([], undefined, catalog, region).reportTo.find(
      (r) => r.id === 'gh-gov-fraud-line',
    );
    expect(gov?.sourceType).toBe('state-news');
  });

  it('returns no reportTo without a region pack', () => {
    expect(recommend([hit('credential-request', 10)], 'message', catalog).reportTo).toEqual([]);
  });

  it('ignores hits that are not indicators (official lists, unknown ids)', () => {
    const out = recommend([hit('gh-sec-unlicensed', 10), hit('nope')], undefined, catalog, region);
    expect(out.recommendations).toEqual([]);
  });
});
