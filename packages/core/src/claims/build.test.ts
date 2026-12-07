/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadRegionPack } from '../catalog/loaders';
import type { Guided } from '../schemas/guided';
import type { AiReview, RuleHit } from '../types';
import {
  buildClaims,
  buildDeterministicClaims,
  deterministicClaimKind,
  ORGANISATION_CLAIM_TEXT,
  PAY_TO_WORK_CLAIM_TEXT,
  RETURNS_CLAIM_TEXT,
  type ClaimContext,
} from './build';
import { AI_UNVERIFIED_NOTE } from './enforce';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const gh = loadRegionPack(JSON.parse(readFileSync(join(root, 'data/regions/gh.json'), 'utf8')));
if (!gh.ok) throw new Error('gh pack does not validate');
const region = gh.data;
const CSA = 'https://csa.gov.gh/cert-gh-alert45.php';

const hit = (indicatorId: string, source: RuleHit['source'] = 'rule'): RuleHit => ({
  indicatorId,
  severity: 'high',
  weight: 3,
  source,
  evidence: [{ kind: 'text', quote: 'x', start: 0, end: 1 }],
  matchedKeywords: [],
  matchedFeatures: [],
});
const ctx = (over: Partial<ClaimContext> = {}): ClaimContext => ({
  text: 'Some message text.',
  region,
  confirmed: [],
  ...over,
});
const review = (claims: AiReview['claims']): AiReview => ({
  hitReviews: [],
  extraFlags: [],
  claims,
  summary: 'ok',
});
const kinds = (c: ClaimContext) => buildDeterministicClaims(c).map((x) => x.kind);

describe('(a) official list claims', () => {
  it('"Ghstore" as the organisation of an investment gives the CSA claim with its source', () => {
    const out = buildDeterministicClaims(
      ctx({ guided: { kind: 'investment', organisation: 'Ghstore' } }),
    );
    expect(out).toEqual([
      {
        kind: 'official-list',
        text: 'A scheme using the name Ghstore was named in an official warning by Cyber Security Authority, Ghana.',
        status: 'suspicious',
        note: expect.any(String),
        sourceUrl: CSA,
      },
    ]);
  });

  it('matches like message text: case-insensitive, whole phrase', () => {
    expect(
      kinds(ctx({ guided: { kind: 'investment', organisation: 'GHSTORE investment' } })),
    ).toEqual(['official-list']);
    expect(kinds(ctx({ guided: { kind: 'investment', organisation: 'Ghstorez' } }))).not.toContain(
      'official-list',
    );
  });

  it('the same name as a JOB organisation gives no official list claim (investment context only)', () => {
    const out = kinds(ctx({ guided: { kind: 'job', organisation: 'Ghstore' } }));
    expect(out).not.toContain('official-list');
    expect(out).toEqual(['organisation']); // named, but nothing confirms who is behind it
  });

  it('a name in the message text gives the claim when its list rule fired', () => {
    const c = ctx({
      text: 'Join Ghstore Investment today',
      confirmed: [hit('gh-csa-investment-aliases', 'official-list')],
    });
    expect(kinds(c)).toEqual(['official-list']);
    // No confirmed official-list hit (e.g. job context): no claim from the text.
    expect(kinds(ctx({ text: 'Join Ghstore Investment today' }))).toEqual([]);
  });

  it('one claim per entry, even when the text and the answer both name it', () => {
    const c = ctx({
      text: 'Join Ghstore',
      guided: { kind: 'investment', organisation: 'Ghstore' },
      confirmed: [hit('gh-csa-investment-aliases', 'official-list')],
    });
    expect(buildDeterministicClaims(c)).toHaveLength(1);
  });

  it('skips an entry whose source is not official (never calls it an official warning)', () => {
    const news = structuredClone(region);
    for (const e of news.officialLists.flatMap((l) => l.entries)) e.sourceType = 'news';
    expect(
      kinds({ ...ctx({ guided: { kind: 'investment', organisation: 'Ghstore' } }), region: news }),
    ).not.toContain('official-list');
  });
});

describe('(b) an organisation we cannot confirm', () => {
  it('a guided organisation with no list match gives the unverifiable claim', () => {
    const out = buildDeterministicClaims(
      ctx({ guided: { kind: 'job', organisation: 'Armed Forces' } }),
    );
    expect(out).toEqual([
      {
        kind: 'organisation',
        text: ORGANISATION_CLAIM_TEXT,
        status: 'unverifiable',
        note: expect.stringContaining('How to verify this yourself'),
      },
    ]);
  });
  it('is not added when the organisation is on an official list', () => {
    expect(kinds(ctx({ guided: { kind: 'investment', organisation: 'Ghstore' } }))).toEqual([
      'official-list',
    ]);
  });
  it('an AI claim of kind organisation counts as an organisation named', () => {
    const r = review([
      { text: 'Offer from Acme', status: 'unverifiable', note: '', kind: 'organisation' },
    ]);
    expect(kinds(ctx({ review: r }))).toEqual(['organisation']);
  });
  it('no organisation named: no claim', () => {
    expect(kinds(ctx({ guided: { kind: 'job', askedToPay: 'no' } }))).toEqual([]);
  });
  it('a blank answer does not count', () => {
    expect(kinds(ctx({ guided: { kind: 'job', organisation: '' } }))).toEqual([]);
  });
});

describe('(c) asked to pay for a job', () => {
  it('askedToPay yes gives the claim with the exact copy', () => {
    const out = buildDeterministicClaims(ctx({ guided: { kind: 'job', askedToPay: 'yes' } }));
    expect(out).toMatchObject([
      { kind: 'pay-to-work', text: PAY_TO_WORK_CLAIM_TEXT, status: 'suspicious' },
    ]);
    expect(PAY_TO_WORK_CLAIM_TEXT).toBe(
      "You're asked to pay before starting work. Genuine employers don't charge you to get a job.",
    );
  });
  it('a confirmed upfront-fee indicator gives it without any answers', () => {
    expect(kinds(ctx({ confirmed: [hit('upfront-fee-job')] }))).toEqual(['pay-to-work']);
  });
  it.each(['no', 'unsure'] as const)('askedToPay %s gives none', (askedToPay) => {
    expect(kinds(ctx({ guided: { kind: 'job', askedToPay } }))).toEqual([]);
  });
});

describe('(d) fixed or very high returns', () => {
  const inv = (promisedReturn: string): Guided => ({ kind: 'investment', promisedReturn });
  it.each([
    ['40% monthly', true],
    ['5% fee, then 40% monthly', true],
    ['10.5% monthly', true],
    ['9.5% monthly', false],
    ['8% per year', false],
    ['target 2% annually, not guaranteed', false],
    ['guaranteed profit', true],
  ])('promisedReturn "%s" -> claim: %s', (text, expected) => {
    const out = buildDeterministicClaims(ctx({ guided: inv(text) }));
    expect(out.some((c) => c.kind === 'returns')).toBe(expected);
  });
  it('has the exact copy', () => {
    expect(buildDeterministicClaims(ctx({ guided: inv('40% monthly') }))).toMatchObject([
      { text: RETURNS_CLAIM_TEXT, status: 'suspicious' },
    ]);
  });
  it('a confirmed returns indicator gives it without answers', () => {
    expect(kinds(ctx({ confirmed: [hit('guaranteed-high-returns')] }))).toEqual(['returns']);
  });
  it('a job answer called promisedReturn cannot exist, and a job never gets (d) from answers', () => {
    expect(kinds(ctx({ guided: { kind: 'job', promise: '40% monthly guaranteed' } }))).toEqual([]);
  });
});

describe('buildClaims: merge and enforcement', () => {
  it('AI paraphrase of pay-to-work next to the deterministic claim: only (c) remains', () => {
    const r = review([
      {
        text: 'They want money for a uniform before you start.',
        status: 'suspicious',
        note: 'Typical.',
        kind: 'pay-to-work',
      },
    ]);
    const out = buildClaims(ctx({ guided: { kind: 'job', askedToPay: 'yes' }, review: r }));
    expect(out.map((c) => c.text)).toEqual([PAY_TO_WORK_CLAIM_TEXT]);
  });

  it('an AI "verified" claim is never verified; one with a certification or accusation word is dropped', () => {
    const r = review([
      { text: 'Pays GH₵3000 a month.', status: 'verified', note: 'ok', sourceUrl: CSA },
      { text: 'XYZ Ltd is a licensed company.', status: 'verified', note: '' },
      { text: 'XYZ is a scam.', status: 'suspicious', note: '' },
      { text: 'Offers a quick start.', status: 'suspicious', note: 'XYZ is a scam.' },
    ]);
    const out = buildClaims(ctx({ review: r }));
    expect(out).toEqual([
      {
        text: 'Pays GH₵3000 a month.',
        status: 'unverifiable',
        note: AI_UNVERIFIED_NOTE,
        sourceUrl: CSA,
      },
    ]);
  });

  it('uses the region pack issuer names: a full issuer after a notice word is dropped', () => {
    const r = review([
      {
        text: 'Acme appears in a warning from the Securities and Exchange Commission.',
        status: 'suspicious',
        note: '',
        kind: 'other',
      },
      { text: 'Pays GH₵3000 a month.', status: 'unverifiable', note: '', kind: 'other' },
    ]);
    expect(buildClaims(ctx({ review: r })).map((c) => c.text)).toEqual(['Pays GH₵3000 a month.']);
  });

  it('an AI official-list claim never survives: only deterministic (a) says a name is on an official list', () => {
    const r = review([
      {
        text: 'Ghstore appears in an SEC notice.',
        status: 'suspicious',
        note: '',
        kind: 'official-list',
        sourceUrl: CSA,
      },
      {
        text: 'Ghstore appears in an SEC notice.',
        status: 'suspicious',
        note: '',
        kind: 'other',
        sourceUrl: CSA,
      },
    ]);
    const out = buildClaims(
      ctx({ guided: { kind: 'investment', organisation: 'Ghstore' }, review: r }),
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.text).toContain('was named in an official warning by Cyber Security Authority');
  });

  it('removes an AI source that is not an official region URL', () => {
    const r = review([
      {
        text: 'Pays GH₵3000.',
        status: 'unverifiable',
        note: '',
        sourceUrl: 'https://random.example/x',
      },
      {
        text: 'Starts Monday.',
        status: 'unverifiable',
        note: '',
        sourceUrl:
          'https://sec.gov.gh/investment-scam-alert-rise-of-fraudulent-investment-schemes-in-ghana/',
      },
    ]);
    const out = buildClaims(ctx({ review: r }));
    expect(out[0]).not.toHaveProperty('sourceUrl');
    expect(out[1]?.sourceUrl).toContain('sec.gov.gh');
  });

  it('a news-only source on a reportTo entry is not an official source', () => {
    const r = review([
      {
        text: 'Banks warn about this.',
        status: 'unverifiable',
        note: '',
        sourceUrl:
          'https://www.myjoyonline.com/ghana-chamber-of-telecommunications-institutes-warning-systems-to-curb-mobile-money-fraud/',
      },
    ]);
    expect(buildClaims(ctx({ review: r }))[0]).not.toHaveProperty('sourceUrl');
  });

  it('AI unavailable: deterministic claims still appear', () => {
    const out = buildClaims(
      ctx({
        guided: { kind: 'investment', organisation: 'Ghstore', promisedReturn: '40% monthly' },
      }),
    );
    expect(out.map((c) => deterministicClaimKind(c))).toEqual(['official-list', 'returns']);
  });

  it('never carries a kind into the Assessment claims', () => {
    const out = buildClaims(ctx({ guided: { kind: 'job', askedToPay: 'yes' } }));
    expect(out.every((c) => !('kind' in c))).toBe(true);
  });

  it('no deterministic claim certifies an organisation', () => {
    const all = buildDeterministicClaims(
      ctx({
        guided: {
          kind: 'investment',
          organisation: 'Ghstore',
          promisedReturn: 'guaranteed 40% monthly',
        },
        confirmed: [hit('upfront-fee-job')],
      }),
    );
    // Deterministic copy is exempt from the AI list (it says "Genuine employers don't charge"), but it
    // never vouches for a named organisation.
    for (const c of all)
      expect(`${c.text} ${c.note}`).not.toMatch(
        /\b(legit|legitimate|trustworthy|verified company|is verified|is guaranteed|licensed|registered|safe)\b/i,
      );
  });
});

describe('deterministicClaimKind', () => {
  it('reads the kind from the fixed copy and ignores AI claims', () => {
    expect(deterministicClaimKind({ text: PAY_TO_WORK_CLAIM_TEXT })).toBe('pay-to-work');
    expect(deterministicClaimKind({ text: ORGANISATION_CLAIM_TEXT })).toBe('organisation');
    expect(deterministicClaimKind({ text: RETURNS_CLAIM_TEXT })).toBe('returns');
    expect(
      deterministicClaimKind({
        text: 'A scheme using the name X was named in an official warning by Y.',
      }),
    ).toBe('official-list');
    expect(deterministicClaimKind({ text: 'Something the AI said' })).toBeUndefined();
  });
});
