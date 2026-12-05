import { describe, expect, it } from 'vitest';
import { checkCatalogIntegrity } from './integrity';
import { loadCoreCatalog, loadRegionPack } from './loaders';
import { makeCore, makeRegion } from '../test-fixtures';

function core() {
  const r = loadCoreCatalog(makeCore());
  if (!r.ok) throw new Error(JSON.stringify(r.error.issues));
  return r.data;
}
function region(mutate?: (p: ReturnType<typeof makeRegion>) => void) {
  const raw = makeRegion();
  mutate?.(raw);
  const r = loadRegionPack(raw);
  if (!r.ok) throw new Error(JSON.stringify(r.error.issues));
  return r.data;
}

describe('checkCatalogIntegrity', () => {
  it('passes for consistent fixtures', () => {
    expect(checkCatalogIntegrity(core(), [region()])).toEqual([]);
  });

  it('accepts region indicators that reference region reportTo ids', () => {
    const r = region((p) => {
      p.indicators[0]!.recommendations = ['dont-pay', 'gh-report'];
    });
    expect(checkCatalogIntegrity(core(), [r])).toEqual([]);
  });

  it('flags an unknown recommendation id', () => {
    const r = region((p) => {
      p.indicators[0]!.recommendations = ['does-not-exist'];
    });
    expect(checkCatalogIntegrity(core(), [r]).join()).toContain('unknown recommendation id');
  });

  it('flags a region indicator id that duplicates a core id', () => {
    const r = region((p) => {
      p.indicators[0]!.id = 'credential-request';
    });
    expect(checkCatalogIntegrity(core(), [r]).join()).toContain('duplicate indicator id');
  });

  it('flags a reportTo id that collides with a core recommendation id', () => {
    const r = region((p) => {
      p.reportTo[0]!.id = 'dont-pay';
    });
    expect(checkCatalogIntegrity(core(), [r]).join()).toContain(
      'duplicate recommendation/reportTo id',
    );
  });

  it('flags a region indicator weight that does not match its severity', () => {
    const r = region((p) => {
      p.indicators[0]!.weight = 3;
    });
    expect(checkCatalogIntegrity(core(), [r]).join()).toContain('does not match scoring.weights');
  });

  describe('supersedes', () => {
    const withSupersedes = (ids: string[], tweak?: (p: ReturnType<typeof makeRegion>) => void) =>
      region((p) => {
        (p.indicators[0] as Record<string, unknown>).supersedes = ids;
        tweak?.(p);
      });

    it('accepts a superseded core indicator of equal or lower severity', () => {
      // gh-momo-pin-request (critical) supersedes credential-request (critical)
      expect(checkCatalogIntegrity(core(), [withSupersedes(['credential-request'])])).toEqual([]);
    });

    it('flags an id that does not exist in core', () => {
      const p = checkCatalogIntegrity(core(), [withSupersedes(['nope'])]).join();
      expect(p).toContain('supersedes unknown core indicator "nope"');
    });

    it('rejects a region indicator id (supersedes targets core only)', () => {
      const p = region((r) => {
        r.indicators.push({ ...r.indicators[0]!, id: 'gh-other' });
        (r.indicators[0] as Record<string, unknown>).supersedes = ['gh-other'];
      });
      expect(checkCatalogIntegrity(core(), [p]).join()).toContain(
        'supersedes unknown core indicator "gh-other"',
      );
    });

    it('flags a superseding indicator that is less severe than the superseded one', () => {
      const p = withSupersedes(['credential-request'], (r) => {
        r.indicators[0]!.severity = 'high';
        r.indicators[0]!.weight = 4;
      });
      expect(checkCatalogIntegrity(core(), [p]).join()).toContain(
        'is lower than superseded credential-request',
      );
    });

    it('flags an indicator that supersedes itself', () => {
      expect(
        checkCatalogIntegrity(core(), [withSupersedes(['gh-momo-pin-request'])]).join(),
      ).toContain('supersedes itself');
    });
  });

  it('flags two packs with the same region code', () => {
    expect(checkCatalogIntegrity(core(), [region(), region()]).join()).toContain(
      'duplicate region code',
    );
  });
});
