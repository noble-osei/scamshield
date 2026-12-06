import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectUrls, findMalformed } from './collect';

describe('collectUrls', () => {
  it('collects nested reportTo[i].url with its file, JSON path and nearest id', () => {
    const out = collectUrls([
      {
        file: 'data/regions/x.json',
        json: {
          indicators: [{ id: 'a', sourceUrl: 'https://a.example/1' }],
          channels: {
            id: 'ch',
            reportTo: [
              { name: 'n0', url: 'https://r.example/0' },
              { name: 'n1', url: 'https://r.example/1' },
              { name: 'n2', url: 'https://r.example/2' },
              { id: 'own', url: 'https://r.example/3' },
            ],
          },
        },
      },
    ]);
    expect(out.find((o) => o.url === 'https://a.example/1')?.refs).toEqual([
      { file: 'data/regions/x.json', path: 'indicators[0].sourceUrl', id: 'a' },
    ]);
    expect(out.find((o) => o.url === 'https://r.example/3')?.refs).toEqual([
      { file: 'data/regions/x.json', path: 'channels.reportTo[3].url', id: 'own' },
    ]);
    // No id on the object itself: the nearest id above it.
    expect(out.find((o) => o.url === 'https://r.example/1')?.refs[0]).toEqual({
      file: 'data/regions/x.json',
      path: 'channels.reportTo[1].url',
      id: 'ch',
    });
  });

  it('checks a duplicate URL once and reports every place it appears', () => {
    const out = collectUrls([
      { file: 'a.json', json: { x: { id: 'one', sourceUrl: 'https://d.example/' } } },
      { file: 'b.json', json: [{ id: 'two', url: 'https://d.example/' }] },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.refs.map((r) => `${r.file}:${r.path}:${r.id}`)).toEqual([
      'a.json:x.sourceUrl:one',
      'b.json:[0].url:two',
    ]);
  });

  it('ignores other keys, non-http values and non-strings', () => {
    const out = collectUrls([
      {
        file: 'f.json',
        json: {
          link: 'https://other-key.example/',
          sourceUrl: 'ftp://nope.example/',
          url: 42,
          nested: { url: 'mailto:a@b.example', sourceUrl: 'http://ok.example/' },
        },
      },
    ]);
    expect(out.map((o) => o.url)).toEqual(['http://ok.example/']);
    expect(out[0]?.refs[0]?.id).toBeUndefined();
  });

  it('finds the shipped links (every ref names its file)', () => {
    const root = fileURLToPath(new URL('../../../../', import.meta.url));
    const json = JSON.parse(readFileSync(`${root}data/regions/gh.json`, 'utf8')) as unknown;
    const out = collectUrls([{ file: 'data/regions/gh.json', json }]);
    expect(out.length).toBeGreaterThan(10);
    for (const o of out) {
      expect(o.url).toMatch(/^https?:\/\//);
      expect(o.refs.every((r) => r.file === 'data/regions/gh.json')).toBe(true);
    }
  });
});

describe('findMalformed', () => {
  it('flags a link that starts with http(s):// but is not a valid URL, with every place', () => {
    const collected = collectUrls([
      {
        file: 'a.json',
        json: {
          good: { id: 'g', url: 'https://ok.test/' },
          bad: { id: 'b', sourceUrl: 'http://[' },
          alsoBad: [{ url: 'http://[' }],
        },
      },
    ]);
    const bad = findMalformed(collected);
    expect(bad.map((b) => b.url)).toEqual(['http://[']);
    expect(bad[0]!.refs.map((r) => r.path)).toEqual(['bad.sourceUrl', 'alsoBad[0].url']);
  });

  it('flags nothing in the shipped data', () => {
    const files = ['data/indicators/core.json', 'data/regions/gh.json'].map((file) => ({
      file,
      json: JSON.parse(
        readFileSync(fileURLToPath(new URL(`../../../../${file}`, import.meta.url)), 'utf8'),
      ) as unknown,
    }));
    expect(findMalformed(collectUrls(files))).toEqual([]);
  });
});
