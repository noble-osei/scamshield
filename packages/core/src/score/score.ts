import type { RiskLevel, Confidence } from '../schemas/common';
import type { Scoring } from '../schemas/catalog';
import type { AiReview, RuleHit } from '../types';
import { applySupersedes, type SupersedesMap } from '../rules/supersedes';

/** Text shorter than this lowers confidence (docs/specs/p1-engine.md §5). */
export const MIN_CONFIDENT_TEXT_LENGTH = 60;

export interface ScoreContext {
  /**
   * The AI's review. Its `extraFlags` are already evidence-verified by the AI module (flags whose
   * quote is not in the input are dropped there), so a non-empty list counts as verified evidence.
   */
  aiReview?: AiReview;
  /** Length of the submitted text. Omit when not applicable (image-only input). */
  textLength?: number;
  imageUnreadable?: boolean;
  /** Rules-only result (no usable AI): confidence is forced to `low`. */
  degraded: boolean;
  /** From `buildSupersedesMap(region)`. */
  supersedes?: SupersedesMap;
}

export interface ScoreResult {
  risk: RiskLevel;
  confidence: Confidence;
  /** The hits that count: confirmed, with superseded hits folded in. Use these for flags. */
  confirmed: RuleHit[];
  /** Hits the AI rejected and that were honoured (never critical). */
  rejected: RuleHit[];
  /** Critical hits the AI tried to reject; they are kept. */
  keptDespiteRejection: RuleHit[];
  superseded: Array<{ id: string; by: string }>;
  weightSum: number;
  /** True when the AI raised the band by one step. */
  aiRaised: boolean;
  /** Why confidence dropped, for debugging and the UI's "why". */
  confidenceReasons: string[];
}

const BANDS: readonly RiskLevel[] = ['low', 'suspicious', 'high'];
const CONFIDENCE: readonly Confidence[] = ['low', 'medium', 'high'];

function bandFromWeight(sum: number, scoring: Scoring): RiskLevel {
  if (sum >= scoring.thresholds.high) return 'high';
  if (sum >= scoring.thresholds.suspicious) return 'suspicious';
  return 'low';
}

/**
 * Deterministic score (project.md §7.1, docs/specs/p1-engine.md §5). Weights and thresholds come
 * from the catalog's `scoring`; nothing is hard-coded here.
 *
 * 1. A hit is confirmed unless the AI rejected it. A critical hit can never be rejected.
 * 2. Superseded hits are folded into the confirmed hit that supersedes them.
 * 3. Any confirmed critical → `high`; otherwise the weight sum picks the band.
 * 4. The AI may raise the band by at most one step, and only with a verified extra flag.
 * 5. Confidence starts `high` and drops a step per condition; degraded forces `low`.
 */
export function score(hits: readonly RuleHit[], ctx: ScoreContext, scoring: Scoring): ScoreResult {
  const verdicts = new Map<string, 'confirm' | 'reject'>();
  for (const r of ctx.aiReview?.hitReviews ?? []) verdicts.set(r.indicatorId, r.verdict);

  const confirmedRaw: RuleHit[] = [];
  const rejected: RuleHit[] = [];
  const keptDespiteRejection: RuleHit[] = [];
  for (const hit of hits) {
    if (verdicts.get(hit.indicatorId) !== 'reject') confirmedRaw.push(hit);
    else if (hit.severity === 'critical') {
      confirmedRaw.push(hit);
      keptDespiteRejection.push(hit);
    } else rejected.push(hit);
  }

  const { hits: confirmed, superseded } = applySupersedes(
    confirmedRaw,
    ctx.supersedes ?? new Map(),
  );

  const weightSum = confirmed.reduce((sum, h) => sum + scoring.weights[h.severity], 0);
  let risk: RiskLevel = confirmed.some((h) => h.severity === 'critical')
    ? 'high'
    : bandFromWeight(weightSum, scoring);

  // The AI never sets or lowers the band; it can only raise it by one step with evidence.
  let aiRaised = false;
  const suggested = ctx.aiReview?.suggestedRisk;
  if (suggested && (ctx.aiReview?.extraFlags.length ?? 0) > 0) {
    const current = BANDS.indexOf(risk);
    if (BANDS.indexOf(suggested) > current) {
      risk = BANDS[current + 1] ?? risk;
      aiRaised = true;
    }
  }

  const confidenceReasons: string[] = [];
  if (ctx.textLength !== undefined && ctx.textLength < MIN_CONFIDENT_TEXT_LENGTH) {
    confidenceReasons.push('short-text');
  }
  if (ctx.imageUnreadable || ctx.aiReview?.imageReadable === false) {
    confidenceReasons.push('image-unreadable');
  }
  if (rejected.length > 0 || keptDespiteRejection.length > 0)
    confidenceReasons.push('ai-rules-disagree');

  let level = CONFIDENCE.length - 1;
  level = Math.max(0, level - confidenceReasons.length);
  if (ctx.degraded) {
    level = 0;
    confidenceReasons.push('degraded');
  }

  return {
    risk,
    confidence: CONFIDENCE[level] ?? 'low',
    confirmed,
    rejected,
    keptDespiteRejection,
    superseded,
    weightSum,
    aiRaised,
    confidenceReasons,
  };
}
