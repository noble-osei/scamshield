import { describe, expect, it } from 'vitest';
import { shouldRender3D, type ShieldEnv } from './eligibility';

const capable: ShieldEnv = {
  width: 1440,
  reducedMotion: false,
  cores: 8,
  saveData: false,
  webgl: true,
};

describe('shouldRender3D', () => {
  it('renders on a capable desktop', () => {
    expect(shouldRender3D(capable)).toBe(true);
    expect(shouldRender3D({ ...capable, cores: undefined, saveData: undefined })).toBe(true);
  });

  it.each([
    ['mobile width', { width: 390 }],
    ['tablet single-column width', { width: 820 }],
    ['reduced motion', { reducedMotion: true }],
    ['4 cores', { cores: 4 }],
    ['2 cores', { cores: 2 }],
    ['data saver', { saveData: true }],
    ['no webgl', { webgl: false }],
  ] as const)('falls back to the poster for %s', (_name, override) => {
    expect(shouldRender3D({ ...capable, ...override })).toBe(false);
  });
});
