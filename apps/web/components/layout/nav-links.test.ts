import { describe, expect, it } from 'vitest';
import { CHECK_HREF, LEARN_LINK, NAV_LINKS } from './nav-links';

describe('nav links', () => {
  it('Check now opens the real /check page', () => {
    expect(CHECK_HREF).toBe('/check');
  });

  it('section links work from every page, not just the home page', () => {
    expect(NAV_LINKS.map((l) => l.href)).toEqual(['/#how-it-works', '/#accuracy']);
  });

  it('has no bare-hash placeholder left', () => {
    for (const href of [CHECK_HREF, ...NAV_LINKS.map((l) => l.href)]) {
      expect(href).not.toMatch(/^#/);
    }
  });

  it('keeps Learn out of the nav and footer until P6', () => {
    expect(NAV_LINKS.map((l) => l.label)).not.toContain(LEARN_LINK.label);
    expect(NAV_LINKS.map((l) => l.href)).not.toContain(LEARN_LINK.href);
  });
});
