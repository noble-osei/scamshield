import { describe, expect, it } from 'vitest';
import { regions } from '../engine/catalog';
import { regionOptions } from './regions';

describe('regionOptions (AC-3)', () => {
  it('puts Global first and lists each pack by code and name', () => {
    const packs = new Map([
      ['gh', { code: 'gh', name: 'Ghana', extra: 'ignored' }],
      ['ng', { code: 'ng', name: 'Nigeria' }],
    ]);
    expect(regionOptions(packs)).toEqual([
      { code: 'global', name: 'Global' },
      { code: 'gh', name: 'Ghana' },
      { code: 'ng', name: 'Nigeria' },
    ]);
  });

  it('with only Global when no packs are loaded', () => {
    expect(regionOptions(new Map())).toEqual([{ code: 'global', name: 'Global' }]);
  });

  it('lists the real catalog regions, including Ghana', () => {
    const options = regionOptions(regions);
    expect(options[0]).toEqual({ code: 'global', name: 'Global' });
    expect(options.some((o) => o.code === 'gh')).toBe(true);
  });
});
