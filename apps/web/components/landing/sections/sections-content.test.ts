import { describe, expect, it } from 'vitest';
import * as c from './sections-content';

const allCopy = JSON.stringify({ ...c });

describe('landing sections copy', () => {
  it('uses "safe" only in the quoted refusal (plus the proper noun Google Safe Browsing)', () => {
    const withoutProperNoun = allCopy.replace(/Google Safe Browsing/g, '');
    const hits = withoutProperNoun.match(/safe/gi) ?? [];
    expect(hits).toHaveLength(1);
    expect(c.HONEST_HEADLINE).toMatch(/never say ‘safe’/);
  });

  it.each(['legit', 'verified company', 'guaranteed'])('never says "%s"', (w) => {
    expect(allCopy.toLowerCase()).not.toContain(w);
  });

  it('has the five bento tiles, three steps, three risk levels and three privacy bullets', () => {
    expect(c.BENTO.map((t) => t.key)).toEqual([
      'messages',
      'links',
      'screenshots',
      'jobs',
      'investments',
    ]);
    expect(c.HOW_STEPS).toHaveLength(3);
    expect(c.HONEST_LEVELS.map((l) => l.level)).toEqual(['low', 'suspicious', 'high']);
    expect(c.PRIVACY_BULLETS).toHaveLength(3);
  });

  it('lists Safe Browsing with a caveat and the two launch regions', () => {
    const links = c.HOW_STEPS[1];
    expect(links?.points?.some((p) => p.includes('Google Safe Browsing'))).toBe(true);
    expect(links?.note).toMatch(/still be harmful/);
    expect(c.REGIONS).toEqual(['Global', 'Ghana']);
  });
});
