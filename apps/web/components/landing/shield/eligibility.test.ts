import { describe, expect, it } from 'vitest';
import { decideShield, shouldRender3D, type ShieldEnv } from './eligibility';

const capable: ShieldEnv = {
  width: 1440,
  reducedMotion: false,
  cores: 8,
  saveData: false,
  webgl: true,
};

describe('shouldRender3D', () => {
  it.each([3, 4, 6])('renders with %i cores (4-thread laptops are fine)', (cores) => {
    expect(shouldRender3D({ ...capable, cores })).toBe(true);
  });

  it('renders on a capable desktop', () => {
    expect(shouldRender3D(capable)).toBe(true);
    expect(shouldRender3D({ ...capable, cores: undefined, saveData: undefined })).toBe(true);
  });

  it.each([
    ['mobile width', { width: 390 }],
    ['tablet single-column width', { width: 820 }],
    ['reduced motion', { reducedMotion: true }],
    ['2 cores', { cores: 2 }],
    ['data saver', { saveData: true }],
    ['no webgl', { webgl: false }],
  ] as const)('falls back to the poster for %s', (_name, override) => {
    expect(shouldRender3D({ ...capable, ...override })).toBe(false);
  });
});

describe('decideShield', () => {
  it('reports the deciding rule', () => {
    expect(decideShield(capable)).toEqual({ render3D: true, rule: 'eligible' });
    expect(decideShield({ ...capable, width: 800 }).rule).toBe('narrow-viewport');
    expect(decideShield({ ...capable, reducedMotion: true }).rule).toBe('reduced-motion');
    expect(decideShield({ ...capable, cores: 2 }).rule).toBe('low-power-cores');
    expect(decideShield({ ...capable, cores: 1 }).rule).toBe('low-power-cores');
    expect(decideShield({ ...capable, saveData: true }).rule).toBe('save-data');
    expect(decideShield({ ...capable, webgl: false }).rule).toBe('no-webgl2');
  });

  it('checks width before the other rules', () => {
    expect(decideShield({ ...capable, width: 500, cores: 1, webgl: false }).rule).toBe(
      'narrow-viewport',
    );
  });
});
