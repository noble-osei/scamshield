import type { RiskLevel, Confidence } from '../schemas/common';
import type { Scoring } from '../schemas/catalog';
import type { AiReview, RuleHit } from '../types';
import { applySupersedes, type SupersedesMap } from '../rules/supersedes';
import { locateQuote } from '../ai/quotes';
import { isStrongCritical } from './strength';

/** Text shorter than this lowers confidence (docs/specs/p1-engine.md §5). */
export const MIN_CONFIDENT_TEXT_LENGTH = 60;

export interface ScoreContext {
  /**
   * The AI's review. Its `extraFlags` are already evidence-verified by the AI module (flags whose
   * quote is not in the input are dropped there), so a non-empty list counts as verified evidence.
   */
  aiReview?: AiReview;
  /**
   * The submitted text. When given, an AI rejection only counts if its `reason` quotes the text
   * (see `rejectionIsSupported`). Omit it when there is nothing to quote (image-only input);
   * rejections are then taken at face value.
   */
  text?: string;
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
  /**
   * Rejections that were ignored: the reason did not quote the hit's own words, or the AI would
   * have taken a suspicious/high rules result down to `low`.
   * The hit stays confirmed.
   */
  unsupportedRejections: RuleHit[];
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

const QUOTED = /["“”]([^"“”]{3,})["“”]/g;

/**
 * An AI rejection counts only when its reason quotes the submitted text AND the quote covers some
 * of the words that made the rule hit ("update your profile" is fine in "...a routine "update your
 * profile" reminder"; quoting an unrelated sentence is not). So a bare "looks innocent", or a quote
 * about something else, can't erase a warning sign the rules found (docs/specs/p1-engine.md §5).
 * The quote must appear in the text (same matching as AI flag quotes). With no text to check
 * against, the rejection is taken at face value. A hit whose only evidence is a link needs a
 * quote that is part of that link.
 */
export function rejectionIsSupported(
  reason: string,
  text: string | undefined,
  hit: RuleHit,
): boolean {
  if (text === undefined) return true;
  const spans = hit.evidence.flatMap((e) => (e.kind === 'text' ? [e] : []));
  const urls = hit.evidence.flatMap((e) => (e.kind === 'url' ? [e.url.toLowerCase()] : []));
  if (spans.length === 0 && urls.length === 0) return true; // nothing to be about
  for (const m of reason.matchAll(QUOTED)) {
    const quote = m[1]?.trim();
    const at = quote ? locateQuote(text, quote) : null;
    if (!quote || !at) continue;
    if (spans.some((e) => at.start < e.end && e.start < at.end)) return true;
    // Link intel evidence has no text offsets: the quote must be (part of) the link itself.
    if (spans.length === 0) {
      const q = at.text.toLowerCase();
      if (urls.some((u) => u.includes(q) || q.includes(u))) return true;
    }
  }
  return false;
}

/**
 * Deterministic score (project.md §7.1, docs/specs/p1-engine.md §5). Weights and thresholds come
 * from the catalog's `scoring`; nothing is hard-coded here.
 *
 * 1. A hit is confirmed unless the AI rejected it with a reason that quotes the hit's own words in the text. A STRONG
 *    critical hit can never be rejected.
 * 2. Superseded hits are folded into the confirmed hit that supersedes them.
 * 3. Any strong (or AI-confirmed) critical → `high`; a weak critical counts at the `high` weight;
 *    otherwise the weight sum picks the band.
 * 4. The AI may raise the band by at most one step, and only with a verified extra flag.
 * 5. Confidence starts `high` and drops a step per condition; degraded forces `low`.
 */
export function score(hits: readonly RuleHit[], ctx: ScoreContext, scoring: Scoring): ScoreResult {
  const result = scoreOnce(hits, ctx, scoring);
  // The AI's rejections alone may never take real rule evidence down to `low`: if honouring them
  // would leave `low` while the hits as found score suspicious or high, the rejected hits are put
  // back (and the result is recomputed). A missed scam costs more than a cautious "suspicious".
  const review = ctx.aiReview;
  if (review && result.rejected.length > 0 && result.risk === 'low') {
    const withoutRejections = scoreOnce(
      hits,
      {
        ...ctx,
        aiReview: {
          ...review,
          hitReviews: review.hitReviews.filter((r) => r.verdict !== 'reject'),
        },
      },
      scoring,
    );
    if (withoutRejections.risk !== 'low') {
      const already = withoutRejections.confidenceReasons.includes('ai-rules-disagree');
      const level = CONFIDENCE.indexOf(withoutRejections.confidence);
      return {
        ...withoutRejections,
        // Both kinds of ignored rejection: those from the first pass, and the ones put back now.
        unsupportedRejections: [
          ...new Set([
            ...result.unsupportedRejections,
            ...withoutRejections.unsupportedRejections,
            ...result.rejected,
          ]),
        ],
        // The AI and the rules disagree: one step less confident, as for any disagreement.
        confidence: already
          ? withoutRejections.confidence
          : (CONFIDENCE[Math.max(0, level - 1)] ?? 'low'),
        confidenceReasons: already
          ? withoutRejections.confidenceReasons
          : [...withoutRejections.confidenceReasons, 'ai-rules-disagree'],
      };
    }
  }
  return result;
}

function scoreOnce(hits: readonly RuleHit[], ctx: ScoreContext, scoring: Scoring): ScoreResult {
  const verdicts = new Map<string, 'confirm' | 'reject'>();
  const unsupported = new Set<string>();
  const hitById = new Map(hits.map((h) => [h.indicatorId, h]));
  for (const r of ctx.aiReview?.hitReviews ?? []) {
    // A rejection without a quoted reason about the hit's own words is ignored, as if the AI had
    // said nothing.
    const target = hitById.get(r.indicatorId);
    if (r.verdict === 'reject' && target && !rejectionIsSupported(r.reason, ctx.text, target)) {
      unsupported.add(r.indicatorId);
      continue;
    }
    verdicts.set(r.indicatorId, r.verdict);
  }

  // 1. Confirm or reject. Only a STRONG critical hit is protected from rejection; a weak one
  //    (keyword-only, context features) may be rejected like any other hit.
  const confirmedRaw: RuleHit[] = [];
  const rejected: RuleHit[] = [];
  const keptDespiteRejection: RuleHit[] = [];
  const unsupportedRejections = hits.filter((h) => unsupported.has(h.indicatorId));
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
  if (rejected.length > 0 || keptDespiteRejection.length > 0 || unsupportedRejections.length > 0)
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
    unsupportedRejections,
    keptDespiteRejection,
    downgraded,
    superseded,
    weightSum,
    aiRaised,
    confidenceReasons,
  };
}
