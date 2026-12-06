import type { Assessment, Claim, HowToVerify, RegionPack, SourceType } from '@scamshield/core';
import { hostOf } from './report';

/**
 * What /result needs from a region pack to explain claims (spec _root/0003 AC-10, AC-11): the
 * `howToVerify` entries and the source type of every URL a claim may cite. Plain data, so the
 * server page can pass it to the client without shipping the whole pack.
 */
export type VerifyData = {
  howToVerify: HowToVerify[];
  sourceTypes: Record<string, SourceType>;
};

export type VerifyByRegion = Record<string, VerifyData>;

export function buildVerifyData(pack: RegionPack): VerifyData {
  const sourceTypes: Record<string, SourceType> = {};
  for (const list of pack.officialLists)
    for (const e of list.entries) sourceTypes[e.sourceUrl] = e.sourceType;
  for (const r of pack.reportTo) sourceTypes[r.sourceUrl] ??= r.sourceType;
  for (const v of pack.howToVerify) sourceTypes[v.sourceUrl] ??= v.sourceType;
  return { howToVerify: pack.howToVerify, sourceTypes };
}

export type ClaimStatusView = { label: string; icon: 'check' | 'question' | 'warning' };

/** Words first, icon second: status never relies on colour alone. No "verified company" copy. */
export const CLAIM_STATUS: Record<Claim['status'], ClaimStatusView> = {
  verified: { label: 'Confirmed by an official source', icon: 'check' },
  unverifiable: { label: "Couldn't confirm", icon: 'question' },
  suspicious: { label: 'Suspicious', icon: 'warning' },
};

/** "Reported by <host>" when the claim's source is news, else null (official sources show no note). */
export function claimSourceNote(claim: Pick<Claim, 'sourceUrl'>, data?: VerifyData): string | null {
  if (!claim.sourceUrl) return null;
  const type = data?.sourceTypes[claim.sourceUrl];
  if (!type || type === 'official') return null;
  const host = hostOf(claim.sourceUrl);
  return host ? `Reported by ${host}` : null;
}

/** The verify panel is for job and investment checks only (AC-11). */
export function verifyEntries(
  category: Assessment['category'],
  data?: VerifyData,
): HowToVerify[] {
  if (category !== 'job' && category !== 'investment') return [];
  return (data?.howToVerify ?? []).filter((v) => v.for.includes(category));
}

export const showVerifyPanel = (assessment: Assessment, data?: VerifyData): boolean =>
  (assessment.category === 'job' || assessment.category === 'investment') &&
  (verifyEntries(assessment.category, data).length > 0 || assessment.reportTo.length > 0);
