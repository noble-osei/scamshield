import { describe, expect, it } from 'vitest';
import {
  exitCodeFor,
  formatJson,
  formatSummaryMarkdown,
  formatTable,
  stripControl,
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

describe('control characters in printed values', () => {
  const FORGED = '::error::pwned';
  const evil: LinkResult[] = [
    {
      url: `https://a.example/x\n${FORGED}\r\u001b[31m\u2028`,
      status: 'dead',
      detail: `404\n${FORGED}`,
      refs: [
        {
          file: `data/regions/gh.json\n${FORGED}`,
          path: `a\nb.url`,
          id: `x\r\n::set-output name=a::b`,
        },
      ],
    },
  ];
  // Tab is allowed to be absent too: nothing but plain printable text may remain.
  const noControl = (text: string) => expect(stripControl(text)).toBe(text);

  it('stripControl removes C0, DEL, C1 and line separators but keeps ordinary text', () => {
    expect(stripControl('a\nb\rc\u0000d\u001be\u007ff\u0085g\u2028h\u2029i')).toBe('abcdefghi');
    expect(stripControl('https://gov.gh/página › x (id)')).toBe('https://gov.gh/página › x (id)');
  });

  it('the table has no control characters, and a value cannot start a new line', () => {
    const table = formatTable(evil);
    noControl(table.replaceAll('\n', ''));
    expect(table.split('\n').filter((l) => l.startsWith('::'))).toEqual([]);
    expect(table.split('\n')).toHaveLength(4);
  });

  it('the summary markdown has no control characters or injected lines', () => {
    const md = formatSummaryMarkdown(evil);
    noControl(md.replaceAll('\n', ''));
    expect(md.split('\n').filter((l) => l.startsWith('::'))).toEqual([]);
    const row = md.split('\n').filter((l) => l.startsWith('| dead'));
    expect(row).toHaveLength(1);
  });

  it('the JSON output carries the stripped values', () => {
    const out = JSON.parse(formatJson(evil)) as {
      links: { url: string; detail: string; places: string[] }[];
    };
    const link = out.links[0]!;
    for (const v of [link.url, link.detail, ...link.places]) noControl(v);
    expect(link.detail).toBe(`404${FORGED}`);
  });
});
