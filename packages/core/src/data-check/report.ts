import type { LinkStatus } from './check';
import type { SourceRef } from './collect';

export interface LinkResult {
  url: string;
  status: LinkStatus;
  detail: string;
  refs: SourceRef[];
}

export interface Totals {
  ok: number;
  unreachable: number;
  dead: number;
}

export function totals(results: readonly LinkResult[]): Totals {
  const t: Totals = { ok: 0, unreachable: 0, dead: 0 };
  for (const r of results) t[r.status] += 1;
  return t;
}

export const totalsLine = (results: readonly LinkResult[]): string => {
  const t = totals(results);
  return `${t.ok} ok, ${t.unreachable} unreachable, ${t.dead} dead`;
};

/** Only `dead` fails the run; `unreachable` never does. */
export const exitCodeFor = (results: readonly LinkResult[]): 0 | 1 =>
  results.some((r) => r.status === 'dead') ? 1 : 0;

/**
 * Removes control characters (newlines included) and Unicode line separators from a value that came
 * from the data files or the network, so it cannot forge log lines or workflow commands.
 */
export const stripControl = (value: string): string =>
  [...value].filter((ch) => !isControl(ch.codePointAt(0)!)).join('');

/** C0 controls, DEL, C1 controls and the Unicode line and paragraph separators. */
const isControl = (c: number): boolean =>
  c <= 0x1f || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029;

export const formatRef = (ref: SourceRef): string =>
  stripControl(`${ref.file} › ${ref.path}${ref.id !== undefined ? ` (${ref.id})` : ''}`);

const ORDER: Record<LinkStatus, number> = { dead: 0, unreachable: 1, ok: 2 };
const bySeverity = (results: readonly LinkResult[]): LinkResult[] =>
  [...results].sort((a, b) => ORDER[a.status] - ORDER[b.status]);

/** Plain table: status, URL, final status code or error code, then every place the URL appears. */
export function formatTable(results: readonly LinkResult[]): string {
  const lines: string[] = [];
  for (const r of bySeverity(results)) {
    lines.push(`${r.status.padEnd(11)} ${stripControl(r.url)}  [${stripControl(r.detail)}]`);
    for (const ref of r.refs) lines.push(`            ${formatRef(ref)}`);
  }
  lines.push('', totalsLine(results));
  return lines.join('\n');
}

export function formatJson(results: readonly LinkResult[]): string {
  return JSON.stringify(
    {
      totals: totals(results),
      links: bySeverity(results).map((r) => ({
        status: r.status,
        url: stripControl(r.url),
        detail: stripControl(r.detail),
        places: r.refs.map(formatRef),
      })),
    },
    null,
    2,
  );
}

const cell = (s: string): string => stripControl(s).replaceAll('|', '\\|');

/** Markdown for the job summary: only the dead and unreachable links, then the totals. */
export function formatSummaryMarkdown(results: readonly LinkResult[]): string {
  const problems = bySeverity(results).filter((r) => r.status !== 'ok');
  const lines = ['## Source link check', '', `**${totalsLine(results)}**`, ''];
  if (problems.length > 0) {
    lines.push('| Status | URL | Result | Where |', '| --- | --- | --- | --- |');
    for (const r of problems)
      lines.push(
        `| ${r.status} | ${cell(r.url)} | ${cell(r.detail)} | ${r.refs.map((x) => cell(formatRef(x))).join('<br>')} |`,
      );
  }
  return `${lines.join('\n')}\n`;
}

/** Appends the summary only when `GITHUB_STEP_SUMMARY` is set. Returns whether it wrote. */
export function writeStepSummary(
  results: readonly LinkResult[],
  env: Readonly<Record<string, string | undefined>>,
  append: (path: string, text: string) => void,
): boolean {
  const path = env.GITHUB_STEP_SUMMARY;
  if (!path) return false;
  append(path, formatSummaryMarkdown(results));
  return true;
}
