import { describe, expect, it } from 'vitest';
import type { RuleHit } from '../types';
import { applySupersedes, buildSupersedesMap } from './supersedes';
import { loadRegionPack } from '../catalog/loaders';
import { makeRegion } from '../test-fixtures';

const hit = (id: string, over: Partial<RuleHit> = {}): RuleHit => ({
  indicatorId: id,
  severity: 'high',
  weight: 4,
  source: 'rule',
  evidence: [{ kind: 'text', quote: id, start: 0, end: id.length }],
  matchedKeywords: [id],
  matchedFeatures: [],
  ...over,
});
const map = new Map([['gh-a', ['core-a', 'core-b']]]);

describe('applySupersedes', () => {
  it('folds superseded hits into the superseding one and merges evidence, keywords and features', () => {
    const r = applySupersedes(
      [hit('core-a', { matchedFeatures: ['deadline'] }), hit('gh-a'), hit('core-b'), hit('other')],
      map,
    );
    expect(r.hits.map((h) => h.indicatorId)).toEqual(['gh-a', 'other']);
    const merged = r.hits[0]!;
    expect(merged.evidence.map((e) => (e.kind === 'text' ? e.quote : ''))).toEqual([
      'gh-a',
      'core-a',
      'core-b',
    ]);
    expect(merged.matchedKeywords).toEqual(['gh-a', 'core-a', 'core-b']);
    expect(merged.matchedFeatures).toEqual(['deadline']);
    expect(r.superseded).toEqual([
      { id: 'core-a', by: 'gh-a' },
      { id: 'core-b', by: 'gh-a' },
    ]);
  });

  it('keeps a hit when its superseding indicator did not hit (or was not confirmed)', () => {
    const r = applySupersedes([hit('core-a'), hit('core-b')], map);
    expect(r.hits.map((h) => h.indicatorId)).toEqual(['core-a', 'core-b']);
    expect(r.superseded).toEqual([]);
  });

  it('does not duplicate identical evidence', () => {
    const shared = { kind: 'text', quote: 'x', start: 1, end: 2 } as const;
    const r = applySupersedes(
      [hit('core-a', { evidence: [shared] }), hit('gh-a', { evidence: [shared] })],
      map,
    );
    expect(r.hits[0]?.evidence).toEqual([shared]);
  });

  it('does not mutate its input', () => {
    const input = [hit('core-a'), hit('gh-a')];
    const copy = JSON.stringify(input);
    applySupersedes(input, map);
    expect(JSON.stringify(input)).toBe(copy);
  });

  it('is a no-op for an empty map', () => {
    const input = [hit('core-a'), hit('gh-a')];
    expect(applySupersedes(input, new Map()).hits).toEqual(input);
  });
});

describe('buildSupersedesMap', () => {
  it('reads supersedes from region indicators and ignores the rest', () => {
    const raw = makeRegion();
    (raw.indicators[0] as Record<string, unknown>).supersedes = ['credential-request'];
    const parsed = loadRegionPack(raw);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
    expect([...buildSupersedesMap(parsed.data)]).toEqual([
      ['gh-momo-pin-request', ['credential-request']],
    ]);
    expect(buildSupersedesMap(undefined).size).toBe(0);
  });
});
