import type { ClaimKind } from '../schemas/assessment';
import type { Claim } from '../schemas/assessment';
import type { AiClaim } from '../types';
import { isOfficialSourceUrl } from './official-sources';

/**
 * Words an AI claim may never use about an organisation or offer (spec _root/0003 AC-7b).
 * `verified` and `guaranteed` count only when they certify ("is verified", "verified company",
 * "is guaranteed", "guaranteed safe"): warnings use them ("could not be verified", "promises
 * guaranteed returns"), so the bare words stay allowed.
 */
export const CERTIFICATION = new RegExp(
  [
    String.raw`\b(?:legit|legitimate|licensed|registered|genuine|safe|approved|authori[sz]ed|trustworthy)\b`,
    String.raw`\bis\s+verified\b`,
    String.raw`\bverified\s+(?:company|business|organi[sz]ation|employer)\b`,
    String.raw`\bis\s+guaranteed\b`,
    String.raw`\bguaranteed\s+(?:safe|legit|legitimate)\b`,
  ].join('|'),
  'iu',
);
/** Words only the deterministic official-warning claim may use (AC-7c). */
const ACCUSATION =
  /\b(?:scam(?:s|mer|mers|med|ming)?|fraud(?:s|ster|sters|ulent|ulently)?|fake[sd]?|ponzi(?:s)?|illegal(?:ly)?|unlicensed)\b/iu;

/**
 * Wording that says a name is in an official notice, warning or list. Only deterministic claim (a)
 * may say that, with the issuer's words and link, so an AI claim that does is dropped, however it
 * is phrased and whatever kind it carries ("XYZ appears in an SEC notice").
 */
const BASE_ISSUERS = [
  'official',
  'sec',
  'csa',
  'securities and exchange commission',
  'cyber security authority',
];
const NOTICE = '(?:notices?|warnings?|alerts?|advisor(?:y|ies)|lists?)';
const escapeRe = (s: string): string =>
  s
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
    .replace(/\s+/gu, '\\s+');

const wordingCache = new Map<string, RegExp>();
/**
 * The official-notice wording check, with the issuer names of the region pack's official lists
 * (e.g. "Securities and Exchange Commission, Ghana" also counts as "Securities and Exchange
 * Commission") next to the built-in ones, so a full name after a notice word is caught too.
 */
function officialNoticeWording(issuers: readonly string[]): RegExp {
  const names = new Set(BASE_ISSUERS);
  for (const issuer of issuers) {
    names.add(issuer.toLowerCase().trim());
    const short = issuer.split(',')[0]?.toLowerCase().trim();
    if (short) names.add(short);
  }
  const alternation = [...names]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|');
  const cached = wordingCache.get(alternation);
  if (cached) return cached;
  // Token boundaries made of lookarounds: `\\b` fails after a name that ends in punctuation, such as
  // "Bank of Ghana (BoG)", and still keeps "sec" from matching inside "secret".
  const issuer = `(?<![\\p{L}\\p{N}])(?:${alternation})(?![\\p{L}\\p{N}])`;
  const re = new RegExp(
    `${issuer}[^.]{0,60}\\b${NOTICE}\\b|\\b${NOTICE}\\b[^.]{0,60}${issuer}`,
    'iu',
  );
  wordingCache.set(alternation, re);
  return re;
}

export const AI_UNVERIFIED_NOTE = "We couldn't confirm this from an official source.";
export const MAX_CLAIMS = 6;

export interface KindedClaim extends Claim {
  kind: ClaimKind;
}

/**
 * Core can't read a source page, so an AI claim is never `verified`; an `official-list` claim or one
 * worded like an official notice is dropped (only claim (a) may say that); a certification or
 * accusation word in the text or note drops it; a source that isn't an official region URL is
 * removed. Returns null for a dropped claim.
 */
export function enforceAiClaim(
  claim: AiClaim,
  official: ReadonlySet<string>,
  issuers: readonly string[] = [],
): KindedClaim | null {
  const words = `${claim.text}\n${claim.note}`;
  const notice = officialNoticeWording(issuers);
  // Per field: `[^.]` also matches the newline, so an issuer ending the text and a notice word
  // starting the note would otherwise join into one phrase.
  if (claim.kind === 'official-list' || notice.test(claim.text) || notice.test(claim.note))
    return null;
  // Certification phrases span words, so test each field alone: "could not be verified" in the text
  // and "Company details…" in the note must not join into "verified Company".
  if (CERTIFICATION.test(claim.text) || CERTIFICATION.test(claim.note)) return null;
  if (ACCUSATION.test(words)) return null;
  const { kind = 'other', sourceUrl, ...rest } = claim;
  const verified = rest.status === 'verified';
  return {
    ...rest,
    kind,
    ...(verified ? { status: 'unverifiable' as const, note: AI_UNVERIFIED_NOTE } : {}),
    ...(sourceUrl !== undefined && isOfficialSourceUrl(sourceUrl, official) ? { sourceUrl } : {}),
  };
}

const norm = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * Deterministic claims first. An AI claim is dropped when its kind (other than `other`) is already
 * covered, when its normalised text matches a deterministic claim, or when it repeats an earlier AI
 * claim. Capped at 6.
 */
export function mergeClaims(
  deterministic: readonly KindedClaim[],
  ai: readonly KindedClaim[],
): KindedClaim[] {
  const kinds = new Set(deterministic.map((c) => c.kind));
  const seen = new Set(deterministic.map((c) => norm(c.text)));
  const out = [...deterministic];
  for (const c of ai) {
    const key = norm(c.text);
    if ((c.kind !== 'other' && kinds.has(c.kind)) || seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out.slice(0, MAX_CLAIMS);
}
