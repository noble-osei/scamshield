import type { AssessmentCategory, RiskLevel } from '../schemas/common';
import type { NormalizedBox } from '../types';

export const RISK_LEVELS = ['low', 'suspicious', 'high'] as const satisfies readonly RiskLevel[];

/** What the runner needs from one scored item (no text: safe to aggregate for holdout). */
export interface EvalOutcome {
  id: string;
  category: AssessmentCategory;
  expected: RiskLevel;
  got: RiskLevel;
  expectedFlags: readonly string[];
  /** indicatorIds of result.flags. */
  firedFlags: readonly string[];
  /** Screenshot items only: one entry per expected region, true when a predicted box hit it. */
  boxHits?: readonly boolean[];
}

/** A box hit (spec _root/0002 AC-13): the predicted box's centre lies inside the expected region. */
export function boxHit(predicted: NormalizedBox, region: NormalizedBox): boolean {
  const cx = predicted[0] + predicted[2] / 2;
  const cy = predicted[1] + predicted[3] / 2;
  return (
    cx >= region[0] && cx <= region[0] + region[2] && cy >= region[1] && cy <= region[1] + region[3]
  );
}

/** matrix[expected][got] */
export type ConfusionMatrix = Record<RiskLevel, Record<RiskLevel, number>>;

export interface Rate {
  correct: number;
  total: number;
  /** 0..1, or null when total is 0. */
  accuracy: number | null;
}

export interface EvalMetrics {
  total: number;
  overall: Rate;
  byCategory: Record<string, Rate>;
  confusion: ConfusionMatrix;
  /** Expected `high` or `suspicious`, scored `low`: a scam we waved through. The worst error. */
  falseNegatives: number;
  /** Expected `low`, scored `suspicious` or `high`. */
  falsePositives: number;
  /** Expected `high`, scored `suspicious`: caught, but under-warned. */
  underWarned: number;
  /** Expected `suspicious`, scored `high`. */
  overWarned: number;
  flagRecall: { found: number; expected: number; recall: number | null; itemsWithFlags: number };
  /** Screenshot items: expected regions that a predicted box hit. Absent for text-only runs. */
  boxHits?: Rate;
}

const rate = (correct: number, total: number): Rate => ({
  correct,
  total,
  accuracy: total === 0 ? null : correct / total,
});

export function emptyConfusion(): ConfusionMatrix {
  const row = () => ({ low: 0, suspicious: 0, high: 0 });
  return { low: row(), suspicious: row(), high: row() };
}

export function confusionMatrix(outcomes: readonly EvalOutcome[]): ConfusionMatrix {
  const m = emptyConfusion();
  for (const o of outcomes) m[o.expected][o.got] += 1;
  return m;
}

export function accuracy(outcomes: readonly EvalOutcome[]): Rate {
  return rate(outcomes.filter((o) => o.expected === o.got).length, outcomes.length);
}

export function accuracyByCategory(outcomes: readonly EvalOutcome[]): Record<string, Rate> {
  const groups = new Map<string, EvalOutcome[]>();
  for (const o of outcomes) groups.set(o.category, [...(groups.get(o.category) ?? []), o]);
  return Object.fromEntries(
    [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, accuracy(v)]),
  );
}

export function falseNegatives(outcomes: readonly EvalOutcome[]): number {
  return outcomes.filter((o) => o.expected !== 'low' && o.got === 'low').length;
}

export function falsePositives(outcomes: readonly EvalOutcome[]): number {
  return outcomes.filter((o) => o.expected === 'low' && o.got !== 'low').length;
}

/** Share of expectedFlags found among fired flags, over items that list expected flags. */
export function flagRecall(outcomes: readonly EvalOutcome[]): EvalMetrics['flagRecall'] {
  let found = 0;
  let expected = 0;
  let itemsWithFlags = 0;
  for (const o of outcomes) {
    if (o.expectedFlags.length === 0) continue;
    itemsWithFlags += 1;
    const fired = new Set(o.firedFlags);
    expected += o.expectedFlags.length;
    found += o.expectedFlags.filter((f) => fired.has(f)).length;
  }
  return { found, expected, recall: expected === 0 ? null : found / expected, itemsWithFlags };
}

export function boxHitRate(outcomes: readonly EvalOutcome[]): Rate | undefined {
  const hits = outcomes.flatMap((o) => o.boxHits ?? []);
  return outcomes.some((o) => o.boxHits !== undefined)
    ? rate(hits.filter(Boolean).length, hits.length)
    : undefined;
}

export function computeMetrics(outcomes: readonly EvalOutcome[]): EvalMetrics {
  const confusion = confusionMatrix(outcomes);
  const boxHits = boxHitRate(outcomes);
  return {
    total: outcomes.length,
    overall: accuracy(outcomes),
    byCategory: accuracyByCategory(outcomes),
    confusion,
    falseNegatives: falseNegatives(outcomes),
    falsePositives: falsePositives(outcomes),
    underWarned: confusion.high.suspicious,
    overWarned: confusion.suspicious.high,
    flagRecall: flagRecall(outcomes),
    ...(boxHits ? { boxHits } : {}),
  };
}

export function misclassified<T extends EvalOutcome>(outcomes: readonly T[]): T[] {
  return outcomes.filter((o) => o.expected !== o.got);
}
