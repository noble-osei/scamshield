import { normalizeText } from '../extract/normalize';
import type { Evidence, LinkInfo } from '../schemas/assessment';
import type { AppliesTo } from '../schemas/common';
import type { CoreCatalog, CoreIndicator, RegionIndicator, RegionPack } from '../schemas/catalog';
import type { Features, FeatureHit, RuleHit } from '../types';
import { findPhrase } from './keywords';
import { matchOfficialLists } from './official-lists';
import type { RuleInput } from './types';

/** Evidence items kept per signal, so one noisy indicator can't flood the result. */
const MAX_FEATURE_EVIDENCE = 3;
/** A site younger than this many days counts as new (feature `domain_age_days_lt_30`). */
const NEW_DOMAIN_DAYS = 30;

type Indicator = CoreIndicator | RegionIndicator;

/**
 * Features that describe context rather than an action: "this is about a job", "this claims to
 * be an institution". They never raise an indicator on their own. An indicator that lists one
 * (e.g. `upfront-fee-job`: job_context + payment_request) needs ALL its listed features to match
 * through its features, and at least one of them must be a non-context feature. Keywords still
 * match on their own. (Not in spec §2; see the PR's Assumptions.)
 */
export const CONTEXT_FEATURES: readonly string[] = ['job_context', 'claims_institution'];

function featuresQualify(listed: readonly string[], matched: readonly string[]): boolean {
  if (matched.length === 0) return false;
  const hasContext = listed.some((f) => CONTEXT_FEATURES.includes(f));
  if (!hasContext) return true; // any one feature is enough
  return (
    listed.some((f) => !CONTEXT_FEATURES.includes(f)) && listed.every((f) => matched.includes(f))
  );
}

/**
 * Is the indicator eligible for this input? Category unknown → every indicator is (spec §2).
 * Otherwise `appliesTo` must contain the category, or `image` for an input that includes an image.
 */
export function appliesToInput(appliesTo: readonly AppliesTo[], input: RuleInput): boolean {
  if (!input.category) return true;
  if (appliesTo.includes(input.category)) return true;
  const hasImage = input.inputType === 'image' || input.inputType === 'mixed';
  return hasImage && appliesTo.includes('image');
}

/** Evidence for the features that only URL intel can set. */
function linkEvidence(feature: string, links: readonly LinkInfo[]): Evidence[] {
  const out: Evidence[] = [];
  for (const link of links) {
    switch (feature) {
      case 'safe_browsing_match':
        if (link.safeBrowsing === 'flagged') {
          out.push({
            kind: 'url',
            url: link.input,
            part: 'reputation',
            detail: 'Listed by Google Safe Browsing as a suspected phishing or malware site',
          });
        }
        break;
      case 'lookalike_of_brand':
        if (link.lookalikeOf) {
          out.push({
            kind: 'url',
            url: link.input,
            part: 'domain',
            detail: `The address looks like ${link.lookalikeOf}`,
          });
        }
        break;
      case 'domain_age_days_lt_30':
        if (link.domainAgeDays !== undefined && link.domainAgeDays < NEW_DOMAIN_DAYS) {
          out.push({
            kind: 'url',
            url: link.input,
            part: 'domain',
            detail: `The domain was registered ${link.domainAgeDays} day(s) ago`,
          });
        }
        break;
      case 'is_shortener':
        if (link.shortener) {
          out.push({
            kind: 'url',
            url: link.input,
            part: link.hops > 0 ? 'redirect' : 'domain',
            detail: link.finalUrl
              ? `A shortened link that leads to ${link.finalUrl}`
              : 'A shortened link that hides its destination',
          });
        }
        break;
    }
  }
  return out;
}

const textEvidence = (h: FeatureHit): Evidence => ({
  kind: 'text',
  quote: h.text,
  start: h.start,
  end: h.end,
});

function dedupe(evidence: Evidence[]): Evidence[] {
  const seen = new Set<string>();
  return evidence.filter((e) =>
    seen.has(JSON.stringify(e)) ? false : (seen.add(JSON.stringify(e)), true),
  );
}

/**
 * Match the catalog (core + the active region pack) against a submission.
 * Deterministic. Keyword matching is word-bounded on NFKC/lower-cased text and every text span is
 * mapped back to the ORIGINAL text. An indicator hits when ≥ 1 keyword or ≥ 1 feature matches.
 * Indicators with no signals (AI-only) never hit here. Supersedes is applied later, on confirmed
 * hits (see `applySupersedes`).
 */
export function matchRules(
  input: RuleInput,
  features: Features,
  catalog: CoreCatalog,
  region?: RegionPack,
): RuleHit[] {
  const n = normalizeText(input.text);
  const links = input.links ?? [];
  const indicators: Indicator[] = [...catalog.indicators, ...(region?.indicators ?? [])];
  const hits: RuleHit[] = [];

  for (const ind of indicators) {
    if (!appliesToInput(ind.appliesTo, input)) continue;

    const evidence: Evidence[] = [];
    const matchedKeywords: string[] = [];
    const matchedFeatures: string[] = [];

    for (const keyword of ind.signals.keywords) {
      const found = findPhrase(n, keyword, { skipNegated: true });
      if (found) {
        evidence.push(found);
        matchedKeywords.push(keyword);
      }
    }
    for (const feature of ind.signals.features) {
      const fromText = features.featureHits.filter((h) => h.feature === feature);
      const fromLinks = linkEvidence(feature, links);
      if (fromText.length === 0 && fromLinks.length === 0) continue;
      matchedFeatures.push(feature);
      evidence.push(...fromText.slice(0, MAX_FEATURE_EVIDENCE).map(textEvidence), ...fromLinks);
    }

    const featuresHit = featuresQualify(ind.signals.features, matchedFeatures);
    if (matchedKeywords.length === 0 && !featuresHit) continue;
    const unique = dedupe(evidence);
    hits.push({
      indicatorId: ind.id,
      severity: ind.severity,
      weight: ind.weight,
      source: unique.every((e) => e.kind === 'url') ? 'url-intel' : 'rule',
      evidence: unique.sort(byPosition),
      matchedKeywords,
      matchedFeatures,
    });
  }

  // Official lists apply in investment context only: an investment category, a high-return claim,
  // or any investment indicator that hit.
  const categoryOf = new Map(indicators.map((i) => [i.id, i.category]));
  const investment =
    input.category === 'investment' ||
    features.features.includes('high_return_percentage') ||
    hits.some((h) => categoryOf.get(h.indicatorId) === 'investment');
  hits.push(
    ...matchOfficialLists(
      n,
      region?.officialLists ?? [],
      { investment },
      (s) => catalog.scoring.weights[s],
    ),
  );
  return hits;
}

/** Text evidence in reading order; URL evidence keeps its place after the text. */
function byPosition(a: Evidence, b: Evidence): number {
  const pos = (e: Evidence) => (e.kind === 'text' ? e.start : Number.MAX_SAFE_INTEGER);
  return pos(a) - pos(b);
}
