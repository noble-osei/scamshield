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

  it('flags two packs with the same region code', () => {
    expect(checkCatalogIntegrity(core(), [region(), region()]).join()).toContain(
      'duplicate region code',
    );
  });
});
