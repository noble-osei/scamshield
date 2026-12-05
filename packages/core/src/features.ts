/**
 * Closed list of signal features an indicator can reference (docs/project.md §7.3).
 * Extractors (P1) and the catalog schema share this list. Adding a feature means adding it here.
 */
export const FEATURES = [
  'claims_institution',
  'deadline',
  'domain_age_days_lt_30',
  'high_return_percentage',
  'is_shortener',
  'job_context',
  'lookalike_of_brand',
  'payment_request',
  'requests_secret_code',
  'safe_browsing_match',
  'short_timeframe',
] as const;

export type Feature = (typeof FEATURES)[number];
