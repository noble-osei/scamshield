// TypeScript 6 does not auto-include @types/*; this test reads fixtures and data with node:fs.
/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadCoreCatalog, loadRegionPack } from '../catalog/loaders';
import { extract } from '../extract';
import { matchRules } from '../rules/match';
import { buildSupersedesMap } from '../rules/supersedes';
import type { AssessmentCategory } from '../schemas/common';
import { score } from './score';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (rel: string): unknown => JSON.parse(readFileSync(join(root, rel), 'utf8'));
const core = loadCoreCatalog(read('data/indicators/core.json'));
const gh = loadRegionPack(read('data/regions/gh.json'));
if (!core.ok || !gh.ok) throw new Error('shipped data does not validate');
const catalog = core.data;
const ghPack = gh.data;

interface Fixture {
  id: string;
  category: AssessmentCategory;
  region: string;
  expected: 'low' | 'suspicious' | 'high';
  text: string;
}
const fixtures = readdirSync(join(root, 'packages/core/fixtures'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => read(`packages/core/fixtures/${f}`) as Fixture);
const fixture = (id: string) => {
  const f = fixtures.find((x) => x.id === id);
  if (!f) throw new Error(`missing fixture ${id}`);
  return f;
};

/** Rules + score with no AI and no URL intel (degraded mode). */
function degraded(f: Fixture) {
  const region = f.region === 'gh' ? ghPack : undefined;
  const features = extract(f.text, { brands: [...catalog.brands, ...(region?.brands ?? [])] });
  const hits = matchRules(
    { text: f.text, inputType: f.category === 'link' ? 'url' : 'text', category: f.category },
    features,
    catalog,
    region,
  );
  const result = score(
    hits,
    { degraded: true, textLength: f.text.length, supersedes: buildSupersedesMap(region) },
    catalog.scoring,
  );
  return { features, result };
}

describe('degraded mode (rules only) on the shipped fixtures', () => {
  it.each(['syn-legit-016', 'syn-legit-004', 'syn-legit-010'])(
    '%s (a legitimate message) is no longer high',
    (id) => {
      expect(degraded(fixture(id)).result.risk).not.toBe('high');
    },
  );

  it.each(['demo-1', 'demo-2'])('%s (OTP request / GAF fee) stays high', (id) => {
    expect(degraded(fixture(id)).result.risk).toBe('high');
  });

  it('demo-1 is high because of a STRONG critical hit; demo-2 too', () => {
    for (const id of ['demo-1', 'demo-2']) {
      const { result } = degraded(fixture(id));
      expect(
        result.confirmed.some((h) => h.severity === 'critical'),
        id,
      ).toBe(true);
      expect(result.downgraded, id).toEqual([]);
    }
  });

  it('the GAF notice ("Do not pay anybody") does not set payment_request', () => {
    expect(degraded(fixture('syn-legit-004')).features.features).not.toContain('payment_request');
  });

  it('a genuine reset notice mentioning "password" is not a credential request (A7)', () => {
    const { result } = degraded(fixture('syn-legit-016'));
    expect(result.downgraded).toEqual([]);
    expect(result.risk).toBe('low');
  });

  it('no legitimate fixture is scored suspicious or high in degraded mode (A7)', () => {
    const wrong = fixtures
      .filter((f) => f.expected === 'low' && degraded(f).result.risk !== 'low')
      .map((f) => f.id);
    expect(wrong).toEqual([]);
  });

  it('no scam fixture is scored low in degraded mode (A7: zero false negatives)', () => {
    // demo-4's only signal is URL intel (look-alike domain), which degraded mode doesn't have.
    const urlIntelOnly = ['demo-4'];
    const missed = fixtures
      .filter(
        (f) =>
          f.expected !== 'low' && !urlIntelOnly.includes(f.id) && degraded(f).result.risk === 'low',
      )
      .map((f) => f.id);
    expect(missed).toEqual([]);
  });

  it('is never worse than the recorded baseline (37 of 41)', () => {
    const correct = fixtures.filter((f) => degraded(f).result.risk === f.expected).length;
    expect(fixtures).toHaveLength(41);
    expect(correct).toBeGreaterThanOrEqual(37);
  });
});
