import { describe, expect, it } from 'vitest';
import {
  exitCodeFor,
  formatJson,
  formatSummaryMarkdown,
  formatTable,
  totalsLine,
  writeStepSummary,
  type LinkResult,
} from './report';

const ref = (path: string, id?: string) => ({
  file: 'data/regions/gh.json',
  path,
  ...(id ? { id } : {}),
});
const results: LinkResult[] = [
  { url: 'https://ok.example/', status: 'ok', detail: '200', refs: [ref('a.sourceUrl', 'a')] },
  {
    url: 'https://slow.example/p|q',
    status: 'unreachable',
    detail: 'TimeoutError',
    refs: [ref('b.url', 'b')],
  },
  {
    url: 'https://gone.example/',
    status: 'dead',
    detail: '404',
    refs: [ref('c.sourceUrl', 'c'), ref('d[1].url')],
  },
];

describe('report', () => {
  it('table lists status, url, code and every place, worst first, with a totals line', () => {
    const table = formatTable(results);
    expect(table.indexOf('dead')).toBeLessThan(table.indexOf('unreachable'));
    expect(table.indexOf('unreachable')).toBeLessThan(table.indexOf('ok '));
    expect(table).toContain('https://gone.example/  [404]');
    expect(table).toContain('data/regions/gh.json › c.sourceUrl (c)');
    expect(table).toContain('data/regions/gh.json › d[1].url');
    expect(table.trimEnd().endsWith('1 ok, 1 unreachable, 1 dead')).toBe(true);
  });

  it('json carries the same facts', () => {
    const parsed = JSON.parse(formatJson(results)) as {
      totals: unknown;
      links: { status: string; places: string[] }[];
    };
    expect(parsed.totals).toEqual({ ok: 1, unreachable: 1, dead: 1 });
    expect(parsed.links[0]).toMatchObject({ status: 'dead' });
    expect(parsed.links[0]?.places).toHaveLength(2);
  });

  it('only dead fails the run; unreachable alone exits 0', () => {
    expect(exitCodeFor(results)).toBe(1);
    expect(exitCodeFor(results.filter((r) => r.status !== 'dead'))).toBe(0);
    expect(exitCodeFor([])).toBe(0);
    expect(totalsLine([])).toBe('0 ok, 0 unreachable, 0 dead');
  });

  it('the summary markdown lists only dead and unreachable, and escapes pipes', () => {
    const md = formatSummaryMarkdown(results);
    expect(md).toContain('| dead | https://gone.example/ | 404 |');
    expect(md).toContain('https://slow.example/p\\|q');
    expect(md).not.toContain('https://ok.example/');
    expect(md).toContain('1 ok, 1 unreachable, 1 dead');
  });

  it('writes the summary only when GITHUB_STEP_SUMMARY is set', () => {
    const writes: [string, string][] = [];
    const append = (p: string, t: string) => void writes.push([p, t]);
    expect(writeStepSummary(results, {}, append)).toBe(false);
    expect(writeStepSummary(results, { GITHUB_STEP_SUMMARY: '' }, append)).toBe(false);
    expect(writes).toEqual([]);
    expect(writeStepSummary(results, { GITHUB_STEP_SUMMARY: '/tmp/s.md' }, append)).toBe(true);
    expect(writes[0]?.[0]).toBe('/tmp/s.md');
    expect(writes[0]?.[1]).toContain('Source link check');
  });
});
