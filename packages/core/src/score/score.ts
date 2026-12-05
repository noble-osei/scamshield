import type { RiskLevel, Confidence } from '../schemas/common';
import type { Scoring } from '../schemas/catalog';
import type { AiReview, RuleHit } from '../types';
import { applySupersedes, type SupersedesMap } from '../rules/supersedes';
import { isStrongCritical } from './strength';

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
  /** STRONG critical hits the AI tried to reject; they are kept. */
  keptDespiteRejection: RuleHit[];
  /** WEAK critical hits scored at the `high` weight (not forcing `high`); the AI has not confirmed them. */
  downgraded: string[];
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
 * 1. A hit is confirmed unless the AI rejected it. A STRONG critical hit can never be rejected.
 * 2. Superseded hits are folded into the confirmed hit that supersedes them.
 * 3. Any strong (or AI-confirmed) critical → `high`; a weak critical counts at the `high` weight;
 *    otherwise the weight sum picks the band.
 * 4. The AI may raise the band by at most one step, and only with a verified extra flag.
 * 5. Confidence starts `high` and drops a step per condition; degraded forces `low`.
 */
export function score(hits: readonly RuleHit[], ctx: ScoreContext, scoring: Scoring): ScoreResult {
  const verdicts = new Map<string, 'confirm' | 'reject'>();
  for (const r of ctx.aiReview?.hitReviews ?? []) verdicts.set(r.indicatorId, r.verdict);

  // 1. Confirm or reject. Only a STRONG critical hit is protected from rejection; a weak one
  //    (keyword-only, context features) may be rejected like any other hit.
  const confirmedRaw: RuleHit[] = [];
  const rejected: RuleHit[] = [];
  const keptDespiteRejection: RuleHit[] = [];
  for (const hit of hits) {
    if (verdicts.get(hit.indicatorId) !== 'reject') confirmedRaw.push(hit);
    else if (isStrongCritical(hit)) {
      confirmedRaw.push(hit);
      keptDespiteRejection.push(hit);
    } else rejected.push(hit);
  }

  // 2. Fold superseded hits into the hit that supersedes them (evidence and features merge, so a
  //    merged hit can become strong).
  const { hits: merged, superseded } = applySupersedes(confirmedRaw, ctx.supersedes ?? new Map());

  // 3. Critical strength: strong, or explicitly confirmed by the AI → critical. Otherwise a weak
  //    critical hit counts at the `high` weight.
  const downgraded: string[] = [];
  const criticalIds = new Set(
    confirmedRaw.filter((h) => h.severity === 'critical').map((h) => h.indicatorId),
  );
  const confirmed: RuleHit[] = merged.map((hit) => {
    if (hit.severity !== 'critical') return hit;
    // The AI's confirmation also counts when it was given to a CRITICAL hit this one absorbed:
    // folding must not lose it. Confirming a weaker absorbed hit says nothing about this one.
    const aiConfirmed =
      verdicts.get(hit.indicatorId) === 'confirm' ||
      superseded.some(
        (s) =>
          s.by === hit.indicatorId && criticalIds.has(s.id) && verdicts.get(s.id) === 'confirm',
      );
    if (isStrongCritical(hit) || aiConfirmed) return hit;
    downgraded.push(hit.indicatorId);
    return { ...hit, severity: 'high', weight: scoring.weights.high };
  });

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
    downgraded,
    superseded,
    weightSum,
    aiRaised,
    confidenceReasons,
  };
}
