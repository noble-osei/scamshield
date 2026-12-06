// TypeScript 6 does not auto-include @types/*; this test (and only this one) uses node:fs.
/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCoreCatalog, loadRegionPack } from './loaders';
import { checkCatalogIntegrity } from './integrity';
import type { CoreCatalog, RegionPack } from '../schemas/catalog';

const dataDir = fileURLToPath(new URL('../../../../data/', import.meta.url));
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

const corePath = join(dataDir, 'indicators', 'core.json');
const regionFiles = readdirSync(join(dataDir, 'regions'))
  .filter((f) => f.endsWith('.json'))
  .sort();

function mustLoadCore(): CoreCatalog {
  const r = loadCoreCatalog(readJson(corePath));
  if (!r.ok) throw new Error(JSON.stringify(r.error.issues, null, 2));
  return r.data;
}

function mustLoadRegion(file: string): RegionPack {
  const r = loadRegionPack(readJson(join(dataDir, 'regions', file)));
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.error.issues, null, 2)}`);
  return r.data;
}

describe('shipped data files', () => {
  it('data/indicators/core.json validates', () => {
    const r = loadCoreCatalog(readJson(corePath));
    expect(r.ok ? [] : r.error.issues).toEqual([]);
  });

  it('at least one region pack ships', () => {
    expect(regionFiles.length).toBeGreaterThan(0);
  });

  describe.each(regionFiles)('data/regions/%s', (file) => {
    it('validates', () => {
      const r = loadRegionPack(readJson(join(dataDir, 'regions', file)));
      expect(r.ok ? [] : r.error.issues).toEqual([]);
    });

    it('region code matches the filename', () => {
      expect(mustLoadRegion(file).code).toBe(basename(file, '.json'));
    });

    it('every reportTo entry has an https sourceUrl and a sourceType', () => {
      for (const r of mustLoadRegion(file).reportTo) {
        expect(r.sourceUrl.startsWith('https://'), r.id).toBe(true);
        expect(['official', 'news', 'state-news']).toContain(r.sourceType);
      }
    });
  });

  it('core + all region packs are cross-referentially consistent', () => {
    const core = mustLoadCore();
    const regions = regionFiles.map(mustLoadRegion);
    expect(checkCatalogIntegrity(core, regions)).toEqual([]);
  });

  it('gh supersedes pairs and official-list severities match spec §3/§4', () => {
    const gh = mustLoadRegion('gh.json');
    const sup = Object.fromEntries(
      gh.indicators.filter((i) => i.supersedes).map((i) => [i.id, i.supersedes]),
    );
    expect(sup).toEqual({
      'gh-momo-fake-reversal': ['wrong-transfer-reversal'],
      'gh-momo-fake-block-or-promo': ['prize-or-refund-bait'],
      'gh-whatsapp-code': ['credential-request'],
    });
    const sev = Object.fromEntries(gh.officialLists.map((l) => [l.id, l.severity]));
    expect(sev).toEqual({ 'gh-sec-unlicensed': 'critical', 'gh-csa-investment-aliases': 'high' });
  });

  it('indicator ids are unique across core + regions', () => {
    const core = mustLoadCore();
    const ids = [
      ...core.indicators.map((i) => i.id),
      ...regionFiles.flatMap((f) => mustLoadRegion(f).indicators.map((i) => i.id)),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('recommendation and reportTo ids share one unique id space', () => {
    const core = mustLoadCore();
    const ids = [
      ...core.recommendations.map((r) => r.id),
      ...regionFiles.flatMap((f) => mustLoadRegion(f).reportTo.map((r) => r.id)),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('Ghana howToVerify (spec _root/0003 AC-12)', () => {
  const gh = mustLoadRegion('gh.json');

  it('has at least one entry for each of job and investment', () => {
    for (const category of ['job', 'investment'] as const)
      expect(gh.howToVerify.some((v) => v.for.includes(category))).toBe(true);
  });

  it('every entry is an official https page on a government or regulator domain', () => {
    for (const v of gh.howToVerify) {
      expect(v.sourceType).toBe('official');
      expect(new URL(v.sourceUrl).hostname).toMatch(/\.gov\.gh$/);
    }
  });

  it('says nothing that certifies an organisation', () => {
    for (const v of gh.howToVerify)
      expect(`${v.title} ${v.body}`).not.toMatch(
        /\b(safe|legit|legitimate|verified company|guaranteed)\b/i,
      );
  });
});
