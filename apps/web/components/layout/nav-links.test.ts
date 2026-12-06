import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHECK_HREF, LEARN_LINK, NAV_LINKS, TRUST_LINKS } from './nav-links';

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

describe('every visible link goes somewhere', () => {
  const webRoot = join(__dirname, '..', '..');

  /** Routes that exist: every app/**\/page.tsx, with (route groups) removed. */
  function routes(dir = join(webRoot, 'app'), prefix = ''): string[] {
    const found: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const group = /^\(.*\)$/.test(entry.name);
        found.push(...routes(join(dir, entry.name), group ? prefix : `${prefix}/${entry.name}`));
      } else if (/^page\.tsx?$/.test(entry.name)) {
        found.push(prefix || '/');
      }
    }
    return found;
  }

  function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const path = join(dir, e.name);
      if (e.isDirectory()) return sources(path);
      return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path] : [];
    });
  }

  const hrefs = [
    ...NAV_LINKS.map((l) => l.href),
    CHECK_HREF,
    ...TRUST_LINKS.map((l) => l.href),
    // nav-links.ts is checked through its exports above; its hidden Learn entry is not shown.
    ...sources(join(webRoot, 'components'))
      .filter((file) => !file.endsWith('nav-links.ts'))
      .flatMap((file) => {
        const text = readFileSync(file, 'utf8');
        return [...text.matchAll(/href(?:=|:\s*)\{?\s*(['"])([^'"]*)\1/g)].map((m) => m[2]!);
      }),
  ];

  it('finds links to check', () => {
    expect(hrefs.length).toBeGreaterThan(3);
  });

  it('has no href that is just "#" or empty', () => {
    expect(hrefs.filter((h) => h === '' || h === '#')).toEqual([]);
  });

  it('points every internal link at a page that exists', () => {
    const known = new Set(routes());
    const missing = hrefs
      .filter((h) => h.startsWith('/') && !h.startsWith('//'))
      .map((h) => h.split(/[#?]/)[0] || '/')
      .filter((path) => !known.has(path));
    expect(missing).toEqual([]);
  });
});
