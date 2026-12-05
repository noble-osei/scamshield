import { FEATURES } from '../features';
import type { Features } from '../types';
import { findDeadlines } from './deadlines';
import { normalizeText, overlaps } from './normalize';
import { findMoney, findPercentages } from './numbers';
import { compileBrands, findOrgs, type BrandInput } from './orgs';
import { findPhones } from './phones';
import { deriveFeatureHits } from './signals';
import { findEmails, findUrls, urlsToAnalyze } from './urls';

export { normalizeText, splitSentences, toOriginalSpan, toTextSpan } from './normalize';
export type { NormalizedText } from './normalize';
export type { BrandInput } from './orgs';
export { hostOf } from './urls';

export interface ExtractOptions {
  /** Catalog brands (core + region) used to recognise brand/organisation names. */
  brands?: readonly BrandInput[];
}

/**
 * Deterministic feature extraction. Pure: no network, no fs.
 * Every item's `start`/`end` index the ORIGINAL `text` (`text.slice(start, end) === item.text`).
 */
export function extract(text: string, options: ExtractOptions = {}): Features {
  const n = normalizeText(text);
  const brandRes = compileBrands(options.brands ?? []);

  const emailCandidates = findEmails(n);
  const urls = findUrls(n, emailCandidates);
  const emails = emailCandidates.filter(
    (e) => !urls.some((u) => u.item.hasScheme && overlaps(e.ns, e.ne, u.ns, u.ne)),
  );
  const phones = findPhones(n);
  const money = findMoney(n);
  const percentages = findPercentages(n);
  const deadlines = findDeadlines(n).map((d) => d.item);
  const orgs = findOrgs(n, brandRes, [...urls, ...emails]);

  const featureHits = deriveFeatureHits({ n, orgs, brandRes, percentages, deadlines });
  const present = new Set(featureHits.map((h) => h.feature));

  return {
    urls: urls.map((u) => u.item),
    urlsToAnalyze: urlsToAnalyze(urls.map((u) => u.item)),
    phones: phones.map((p) => p.item),
    emails: emails.map((e) => e.item),
    money: money.map((m) => m.item),
    percentages: percentages.map((p) => p.item),
    deadlines,
    orgs,
    features: FEATURES.filter((f) => present.has(f)),
    featureHits,
  };
}
