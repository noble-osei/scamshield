import type { Feature } from '../features';
import type { RuleHit } from '../types';

/**
 * Features that show a request is actually being made (a secret code, a payment) or that a link
 * is flagged by Safe Browsing. A critical indicator's hit is STRONG only with one of these in its
 * evidence (docs/specs/p1-engine.md §5, "Critical strength"). Exported so extractors and rules
 * share one list.
 */
export const STRONG_FEATURES = [
  'requests_secret_code',
  'payment_request',
  'safe_browsing_match',
] as const satisfies readonly Feature[];

export type StrongFeature = (typeof STRONG_FEATURES)[number];

const STRONG = new Set<string>(STRONG_FEATURES);

/** Does this hit carry a strong feature? */
export function hasStrongFeature(hit: Pick<RuleHit, 'matchedFeatures'>): boolean {
  return hit.matchedFeatures.some((f) => STRONG.has(f));
}

/**
 * A critical hit is strong when a strong feature is in its evidence. An official-list match
 * (docs/specs/p1-engine.md §4: the exact scheme name in investment context) is strong by nature.
 * Every other critical hit (keyword-only, or context features such as `job_context`) is weak.
 */
export function isStrongCritical(
  hit: Pick<RuleHit, 'severity' | 'source' | 'matchedFeatures'>,
): boolean {
  return hit.severity === 'critical' && (hit.source === 'official-list' || hasStrongFeature(hit));
}
