import { normalizeText } from '../extract/normalize';
import { matchListEntries } from '../rules/official-lists';
import type { Claim, ClaimKind } from '../schemas/assessment';
import type { RegionPack } from '../schemas/catalog';
import type { Guided } from '../schemas/guided';
import type { AiReview, RuleHit } from '../types';
import { enforceAiClaim, mergeClaims, type KindedClaim } from './enforce';
import { officialSourceUrls } from './official-sources';
import { isHighReturn } from './returns';

/** The indicators whose confirmed hit counts as "asked to pay" and "fixed or very high returns". */
const UPFRONT_FEE_INDICATOR = 'upfront-fee-job';
const RETURNS_INDICATOR = 'guaranteed-high-returns';

export const ORGANISATION_CLAIM_TEXT = "We couldn't confirm who is behind this offer.";
export const PAY_TO_WORK_CLAIM_TEXT =
  "You're asked to pay before starting work. Genuine employers don't charge you to get a job.";
export const RETURNS_CLAIM_TEXT =
  'Promises of fixed or very high returns are a common sign of investment fraud.';
const OFFICIAL_LIST_CLAIM_PREFIX = 'A scheme using the name ';

/** The kind of a deterministic claim, read from its fixed copy (the Assessment carries no kind). */
export function deterministicClaimKind(claim: Pick<Claim, 'text'>): ClaimKind | undefined {
  if (claim.text.startsWith(OFFICIAL_LIST_CLAIM_PREFIX)) return 'official-list';
  if (claim.text === ORGANISATION_CLAIM_TEXT) return 'organisation';
  if (claim.text === PAY_TO_WORK_CLAIM_TEXT) return 'pay-to-work';
  if (claim.text === RETURNS_CLAIM_TEXT) return 'returns';
  return undefined;
}

export interface ClaimContext {
  /** The submitted content (text, link, transcript). Never the guided answers. */
  text: string;
  guided?: Guided | undefined;
  region?: RegionPack | undefined;
  /** The rule hits that survived the AI's review. */
  confirmed: readonly RuleHit[];
  /** The AI's review after quote checks; undefined when the AI was unavailable. */
  review?: AiReview | undefined;
}

/** Official-list matches in the content (lists already gated by their rule) and in the organisation answer. */
function officialListClaims(ctx: ClaimContext): { claims: KindedClaim[]; orgMatched: boolean } {
  const claims: KindedClaim[] = [];
  const seen = new Set<string>();
  let orgMatched = false;
  const region = ctx.region;
  if (!region) return { claims, orgMatched };
  const org = ctx.guided?.organisation?.trim();
  const add = (list: RegionPack['officialLists'][number], fromOrg: boolean, text: string): void => {
    for (const m of matchListEntries(normalizeText(text), list)) {
      if (m.entry.sourceType !== 'official') continue;
      if (fromOrg) orgMatched = true;
      const key = `${list.id}\n${m.entry.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      claims.push({
        kind: 'official-list',
        text: `${OFFICIAL_LIST_CLAIM_PREFIX}${m.matchedName} was named in an official warning by ${list.issuer}.`,
        status: 'suspicious',
        note: 'Names can be misused by unrelated businesses, so check the notice linked here.',
        sourceUrl: m.entry.sourceUrl,
      });
    }
  };
  const textLists = new Set(
    ctx.confirmed.filter((h) => h.source === 'official-list').map((h) => h.indicatorId),
  );
  for (const list of region.officialLists) {
    if (textLists.has(list.id)) add(list, false, ctx.text);
    // The organisation answer is matched like message text, with the list's own rule: an
    // investment guided form counts as investment context.
    const applies =
      list.matchRule !== 'investment-context-only' || ctx.guided?.kind === 'investment';
    if (org && applies) add(list, true, org);
  }
  return { claims, orgMatched };
}

/** The claims core builds without the AI (spec _root/0003 AC-5). */
export function buildDeterministicClaims(ctx: ClaimContext): KindedClaim[] {
  const { claims: official, orgMatched } = officialListClaims(ctx);
  const out: KindedClaim[] = [...official];

  const guidedOrg = ctx.guided?.organisation?.trim();
  const aiNamesOrg = ctx.review?.claims.some((c) => c.kind === 'organisation') ?? false;
  const unconfirmedOrg = guidedOrg ? !orgMatched : aiNamesOrg && official.length === 0;
  if (unconfirmedOrg)
    out.push({
      kind: 'organisation',
      text: ORGANISATION_CLAIM_TEXT,
      status: 'unverifiable',
      note: 'See "How to verify this yourself" below for how to check who is behind it.',
    });

  const confirmedIds = new Set(ctx.confirmed.map((h) => h.indicatorId));
  const askedToPay = ctx.guided?.kind === 'job' && ctx.guided.askedToPay === 'yes';
  if (askedToPay || confirmedIds.has(UPFRONT_FEE_INDICATOR))
    out.push({
      kind: 'pay-to-work',
      text: PAY_TO_WORK_CLAIM_TEXT,
      status: 'suspicious',
      note: 'Fees for applications, medicals or uniforms are a common warning sign of a fake job offer.',
    });

  const promised = ctx.guided?.kind === 'investment' ? ctx.guided.promisedReturn : undefined;
  if ((promised && isHighReturn(promised)) || confirmedIds.has(RETURNS_INDICATOR))
    out.push({
      kind: 'returns',
      text: RETURNS_CLAIM_TEXT,
      status: 'suspicious',
      note: 'No investment can promise a fixed profit.',
    });
  return out;
}

/**
 * Every claim for an assessment: the deterministic ones, then the AI's under enforcement (never
 * verified, no certification or accusation words, official sources only), deduped and capped.
 */
export function buildClaims(ctx: ClaimContext): Claim[] {
  const official = officialSourceUrls(ctx.region);
  const issuers = ctx.region?.officialLists.map((l) => l.issuer) ?? [];
  const ai = (ctx.review?.claims ?? []).flatMap((c) => enforceAiClaim(c, official, issuers) ?? []);
  return mergeClaims(buildDeterministicClaims(ctx), ai).map((c) => ({
    text: c.text,
    status: c.status,
    note: c.note,
    ...(c.sourceUrl !== undefined ? { sourceUrl: c.sourceUrl } : {}),
  }));
}
