import { describe, expect, it } from 'vitest';
import { catalog, regions } from './catalog';

describe('engine catalog (AC-1, AC-2)', () => {
  it('loads and validates the core catalog once', () => {
    expect(catalog.indicators.length).toBeGreaterThan(0);
  });

  it('keys region packs by their code and has gh but not global', () => {
    expect(regions.get('gh')?.code).toBe('gh');
    expect(regions.has('global')).toBe(false);
    expect(regions.has('zz')).toBe(false);
  });
});
