import { describe, expect, it } from 'vitest';
import { guessRegion } from './region';

describe('guessRegion (AC-3)', () => {
  const known = ['global', 'gh'];

  it('Africa/Accra gives gh', () => {
    expect(guessRegion({ timeZone: 'Africa/Accra', known })).toBe('gh');
  });

  it('a -GH language gives gh', () => {
    expect(guessRegion({ timeZone: 'Europe/London', languages: ['en-US', 'en-GH'], known })).toBe(
      'gh',
    );
  });

  it('anything else gives global', () => {
    expect(guessRegion({ timeZone: 'Europe/London', languages: ['en-GB'], known })).toBe('global');
    expect(guessRegion({ known })).toBe('global');
  });

  it('a saved choice wins over the guess', () => {
    expect(guessRegion({ saved: 'global', timeZone: 'Africa/Accra', known })).toBe('global');
  });

  it('ignores a saved choice that is not an available region', () => {
    expect(guessRegion({ saved: 'zz', timeZone: 'Europe/London', known })).toBe('global');
  });

  it('falls back to global when the guessed pack is not loaded', () => {
    expect(guessRegion({ timeZone: 'Africa/Accra', known: ['global'] })).toBe('global');
  });
});
