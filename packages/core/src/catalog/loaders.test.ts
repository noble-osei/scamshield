import { describe, expect, it } from 'vitest';
import { loadCoreCatalog, loadRegionPack } from './loaders';
import { makeCore, makeRegion } from '../test-fixtures';

type Json = Record<string, unknown>;
const paths = (r: { ok: boolean; error?: { issues: { path: string }[] } }) =>
  r.error?.issues.map((i) => i.path) ?? [];

describe('loadCoreCatalog', () => {
  it('accepts a valid catalog and returns typed data', () => {
    const r = loadCoreCatalog(makeCore());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.indicators[0]?.sourceType).toBe('official'); // default
  });

  it('does not throw on garbage input', () => {
    for (const bad of [null, undefined, 42, 'x', [], {}]) {
      expect(loadCoreCatalog(bad).ok).toBe(false);
    }
  });

  it('rejects an unknown key (typo)', () => {
    const c = makeCore() as Json;
    c.shortners = [];
    expect(loadCoreCatalog(c).ok).toBe(false);
  });

  it('rejects an unknown key on an indicator', () => {
    const c = makeCore();
    (c.indicators[0] as Json).severty = 'high';
    expect(loadCoreCatalog(c).ok).toBe(false);
  });

  it('rejects an unknown severity', () => {
    const c = makeCore();
    (c.indicators[0] as Json).severity = 'extreme';
    expect(loadCoreCatalog(c).ok).toBe(false);
  });

  it('rejects a weight that does not match its severity', () => {
    const c = makeCore();
    c.indicators[0]!.weight = 4;
    const r = loadCoreCatalog(c);
    expect(r.ok).toBe(false);
    expect(paths(r)).toContain('indicators.0.weight');
  });

  it('rejects an unknown feature', () => {
    const c = makeCore();
    c.indicators[0]!.signals.features = ['requests_secret_cod'];
    expect(loadCoreCatalog(c).ok).toBe(false);
  });

  it('rejects an invalid appliesTo value', () => {
    const c = makeCore();
    c.indicators[0]!.appliesTo = ['text'];
    expect(loadCoreCatalog(c).ok).toBe(false);
  });

  it('rejects a recommendation id that does not exist', () => {
    const c = makeCore();
    c.indicators[0]!.recommendations = ['nope'];
    expect(loadCoreCatalog(c).ok).toBe(false);
  });

  it('rejects duplicate ids', () => {
    const c = makeCore();
    c.indicators.push({ ...c.indicators[0]! });
    expect(loadCoreCatalog(c).ok).toBe(false);
  });

  it('allows empty llmHint and AI-only indicators (no keywords or features)', () => {
    const c = makeCore();
    c.indicators[0]!.signals = { keywords: [], features: [] };
    expect(loadCoreCatalog(c).ok).toBe(true);
  });

  it('allows attribution on an indicator', () => {
    const c = makeCore();
    (c.indicators[0] as Json).attribution = 'Advisory provided by Google';
    expect(loadCoreCatalog(c).ok).toBe(true);
  });
});

describe('loadRegionPack', () => {
  it('accepts a valid pack', () => {
    expect(loadRegionPack(makeRegion()).ok).toBe(true);
  });

  it('does not throw on garbage input', () => {
    for (const bad of [null, undefined, 7, [], {}]) {
      expect(loadRegionPack(bad).ok).toBe(false);
    }
  });

  it('rejects a bad region code', () => {
    for (const code of ['GH', 'gha', 'g', 'global', '']) {
      const p = makeRegion() as Json;
      p.code = code;
      expect(loadRegionPack(p).ok, code).toBe(false);
    }
  });

  it('rejects a region indicator with no sourceUrl', () => {
    const p = makeRegion();
    delete (p.indicators[0] as Json).sourceUrl;
    const r = loadRegionPack(p);
    expect(r.ok).toBe(false);
    expect(paths(r)).toContain('indicators.0.sourceUrl');
  });

  it('rejects a non-https sourceUrl', () => {
    const p = makeRegion();
    p.indicators[0]!.sourceUrl = 'http://example.com/x';
    expect(loadRegionPack(p).ok).toBe(false);
  });

  it('rejects a reportTo entry with no sourceUrl', () => {
    const p = makeRegion();
    delete (p.reportTo[0] as Json).sourceUrl;
    expect(loadRegionPack(p).ok).toBe(false);
  });

  it('requires reportTo.sourceType and restricts its values', () => {
    const missing = makeRegion();
    delete (missing.reportTo[0] as Json).sourceType;
    expect(loadRegionPack(missing).ok).toBe(false);

    const bad = makeRegion();
    (bad.reportTo[0] as Json).sourceType = 'blog';
    expect(loadRegionPack(bad).ok).toBe(false);

    for (const t of ['official', 'news', 'state-news']) {
      const ok = makeRegion();
      (ok.reportTo[0] as Json).sourceType = t;
      expect(loadRegionPack(ok).ok, t).toBe(true);
    }
  });

  it('rejects an unknown key (typo)', () => {
    const p = makeRegion() as Json;
    p.reportto = [];
    expect(loadRegionPack(p).ok).toBe(false);
  });

  it('rejects an unknown reportTo.for value and accepts the allowed ones', () => {
    const bad = makeRegion();
    (bad.reportTo[0] as Json).for = ['everything'];
    expect(loadRegionPack(bad).ok).toBe(false);

    for (const f of ['all', 'payment', 'link-reputation', 'job', 'investment', 'message']) {
      const ok = makeRegion();
      (ok.reportTo[0] as Json).for = [f];
      expect(loadRegionPack(ok).ok, f).toBe(true);
    }
  });

  it('accepts supersedes on a region indicator but not an empty list', () => {
    const ok = makeRegion();
    (ok.indicators[0] as Json).supersedes = ['credential-request'];
    expect(loadRegionPack(ok).ok).toBe(true);
    const empty = makeRegion();
    (empty.indicators[0] as Json).supersedes = [];
    expect(loadRegionPack(empty).ok).toBe(false);
  });

  it('rejects supersedes on a core indicator', () => {
    const c = makeCore();
    (c.indicators[0] as Json).supersedes = ['x'];
    expect(loadCoreCatalog(c).ok).toBe(false);
  });

  it('gives official lists a severity: default high, explicit critical, nothing else', () => {
    const def = loadRegionPack(makeRegion());
    expect(def.ok && def.data.officialLists[0]?.severity).toBe('high');

    const crit = makeRegion();
    (crit.officialLists[0] as Json).severity = 'critical';
    const r = loadRegionPack(crit);
    expect(r.ok && r.data.officialLists[0]?.severity).toBe('critical');

    const bad = makeRegion();
    (bad.officialLists[0] as Json).severity = 'extreme';
    expect(loadRegionPack(bad).ok).toBe(false);
  });

  it('rejects an unknown matchRule', () => {
    const p = makeRegion();
    (p.officialLists[0] as Json).matchRule = 'always';
    expect(loadRegionPack(p).ok).toBe(false);
  });

  it('validates channel values by type', () => {
    const cases: [string, string, boolean][] = [
      ['phone', '0800419419', true],
      ['phone', 'call us', false],
      ['email', 'report@csa.gov.gh', true],
      ['email', 'not-an-email', false],
      ['web', 'https://sec.gov.gh/complaint/', true],
      ['web', 'sec.gov.gh', false],
      ['whatsapp', '+233501603111', true],
      ['whatsapp', '0501603111', false],
      ['ussd', '*170# → 6 (My Wallet) → 4 (Report Fraud)', true],
    ];
    for (const [type, value, ok] of cases) {
      const p = makeRegion();
      p.reportTo[0]!.channels = [{ type, value }];
      expect(loadRegionPack(p).ok, `${type}:${value}`).toBe(ok);
    }
  });
});

describe('howToVerify (spec _root/0003 AC-12)', () => {
  const entry = {
    id: 'gh-verify-x',
    for: ['job'],
    title: 'Check it',
    body: 'Check with the agency.',
    sourceUrl: 'https://csa.gov.gh/cert-gh-alert40.php',
    sourceType: 'official',
  };
  const withEntries = (...entries: Json[]) => ({ ...makeRegion(), howToVerify: entries });

  it('is optional and defaults to none', () => {
    const r = loadRegionPack(makeRegion());
    expect(r.ok && r.data.howToVerify).toEqual([]);
  });
  it('accepts an official https entry for job and investment', () => {
    expect(
      loadRegionPack(withEntries(entry, { ...entry, id: 'y', for: ['job', 'investment'] })).ok,
    ).toBe(true);
  });
  it.each([
    ['a non-official source', { sourceType: 'news' }],
    ['no source type', { sourceType: undefined }],
    ['no sourceUrl', { sourceUrl: undefined }],
    ['an http sourceUrl', { sourceUrl: 'http://csa.gov.gh/x' }],
    ['an empty for list', { for: [] }],
    ['another category', { for: ['message'] }],
    ['an unknown field', { extra: 1 }],
  ])('rejects %s', (_n, over) => {
    expect(loadRegionPack(withEntries({ ...entry, ...over })).ok).toBe(false);
  });
  it('rejects a duplicate id', () => {
    expect(loadRegionPack(withEntries(entry, entry)).ok).toBe(false);
  });
});
