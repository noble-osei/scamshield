import type { Assessment, Flag, RiskLevel } from '@scamshield/core';

export type Segment =
  | { text: string; mark?: undefined }
  | { text: string; mark: { flagIndex: number; severity: RiskLevel; title: string } };

/** Flag severity to the colour of its highlight. `low` severity must not look like a green "OK". */
export function severityToLevel(severity: Flag['severity']): RiskLevel {
  return severity === 'critical' || severity === 'high' ? 'high' : 'suspicious';
}

const SEVERITY_RANK: Record<Flag['severity'], number> = { critical: 3, high: 2, medium: 1, low: 0 };

/** True when the quote really sits at its offsets (AC-8): the only case a highlight is drawn. */
export function evidenceMatches(content: string, e: { quote: string; start: number; end: number }) {
  return e.end <= content.length && content.slice(e.start, e.end) === e.quote;
}

/**
 * Splits `content` into plain and highlighted runs. Only text evidence whose offsets match is
 * highlighted; overlapping ranges keep the earliest (then the more severe) one.
 */
export function buildSegments(content: string, flags: Assessment['flags']): Segment[] {
  const ranges: {
    start: number;
    end: number;
    flagIndex: number;
    severity: RiskLevel;
    rank: number;
    title: string;
  }[] = [];
  flags.forEach((flag, flagIndex) => {
    for (const e of flag.evidence) {
      if (e.kind === 'text' && e.end > e.start && evidenceMatches(content, e)) {
        ranges.push({
          start: e.start,
          end: e.end,
          flagIndex,
          severity: severityToLevel(flag.severity),
          rank: SEVERITY_RANK[flag.severity],
          title: flag.title,
        });
      }
    }
  });
  // Same start: the more severe flag wins, then the longer range.
  ranges.sort((a, b) => a.start - b.start || b.rank - a.rank || b.end - a.end);

  const out: Segment[] = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start < cursor) continue;
    if (r.start > cursor) out.push({ text: content.slice(cursor, r.start) });
    out.push({
      text: content.slice(r.start, r.end),
      mark: { flagIndex: r.flagIndex, severity: r.severity, title: r.title },
    });
    cursor = r.end;
  }
  if (cursor < content.length) out.push({ text: content.slice(cursor) });
  return out;
}
