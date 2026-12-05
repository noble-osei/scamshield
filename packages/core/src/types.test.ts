import { describe, expect, it } from 'vitest';
import { FlagSchema } from './schemas/assessment';
import { AiRequestSchema, AiReviewSchema, RuleHitSchema, type AnalyzeDeps } from './types';

const hit = {
  indicatorId: 'credential-request',
  severity: 'critical',
  weight: 10,
  source: 'rule',
  evidence: [{ kind: 'text', quote: 'enter your pin', start: 0, end: 14 }],
  matchedKeywords: ['pin'],
  matchedFeatures: ['requests_secret_code'],
};

describe('RuleHitSchema', () => {
  it('accepts a valid hit', () => {
    expect(RuleHitSchema.safeParse(hit).success).toBe(true);
  });
  it('requires at least one piece of evidence', () => {
    expect(RuleHitSchema.safeParse({ ...hit, evidence: [] }).success).toBe(false);
  });
  it('rejects unknown keys and bad sources', () => {
    expect(RuleHitSchema.safeParse({ ...hit, extra: 1 }).success).toBe(false);
    expect(RuleHitSchema.safeParse({ ...hit, source: 'ai' }).success).toBe(false);
  });
});

describe('AiRequestSchema', () => {
  const req = {
    text: 'hello',
    inputType: 'text',
    category: 'message',
    region: 'gh',
    regionSummary: 'Common patterns.',
    ruleHits: [hit],
    links: [],
  };
  it('accepts a text request and an image request', () => {
    expect(AiRequestSchema.safeParse(req).success).toBe(true);
    const image = { mimeType: 'image/png', data: new Uint8Array([1, 2, 3]) };
    expect(
      AiRequestSchema.safeParse({ ...req, text: undefined, inputType: 'image', image }).success,
    ).toBe(true);
  });
  it('rejects a bad region and non-binary image data', () => {
    expect(AiRequestSchema.safeParse({ ...req, region: 'GH' }).success).toBe(false);
    expect(
      AiRequestSchema.safeParse({ ...req, image: { mimeType: 'image/png', data: 'abc' } }).success,
    ).toBe(false);
  });
});

describe('AiReviewSchema', () => {
  const review = {
    hitReviews: [
      { indicatorId: 'credential-request', verdict: 'confirm', reason: 'Asks for a PIN.' },
    ],
    extraFlags: [
      {
        slug: 'fake-agent',
        title: 'Claims to be an agent',
        why: 'Unverifiable.',
        severity: 'low',
        quotes: ['agent'],
      },
    ],
    claims: [{ text: 'Licensed', status: 'unverifiable', note: 'No licence number.' }],
    suggestedRisk: 'high',
    imageReadable: true,
    summary: 'Looks like a PIN phishing attempt.',
  };
  it('accepts a full review and a minimal one', () => {
    expect(AiReviewSchema.safeParse(review).success).toBe(true);
    expect(
      AiReviewSchema.safeParse({ hitReviews: [], extraFlags: [], claims: [], summary: 'ok' })
        .success,
    ).toBe(true);
  });
  it('rejects an extra flag with no quote, a bad slug, or an unknown verdict', () => {
    const flag = review.extraFlags[0]!;
    expect(
      AiReviewSchema.safeParse({ ...review, extraFlags: [{ ...flag, quotes: [] }] }).success,
    ).toBe(false);
    expect(
      AiReviewSchema.safeParse({ ...review, extraFlags: [{ ...flag, slug: 'Fake Agent' }] })
        .success,
    ).toBe(false);
    expect(
      AiReviewSchema.safeParse({
        ...review,
        hitReviews: [{ ...review.hitReviews[0]!, verdict: 'maybe' }],
      }).success,
    ).toBe(false);
  });
  it('accepts a reject on a critical hit (score() ignores it, spec §5)', () => {
    const r = {
      ...review,
      hitReviews: [
        { indicatorId: 'credential-request', verdict: 'reject', reason: 'Only delivers a code.' },
      ],
    };
    expect(AiReviewSchema.safeParse(r).success).toBe(true);
  });
  it('uses the same slug pattern as the Assessment ai:<slug> indicatorId', () => {
    const flag = review.extraFlags[0]!;
    const assessmentFlag = (indicatorId: string) =>
      FlagSchema.safeParse({
        indicatorId,
        title: 't',
        why: 'w',
        severity: 'low',
        source: 'ai',
        evidence: [{ kind: 'text', quote: 'q', start: 0, end: 1 }],
      }).success;
    for (const slug of [
      'fake-agent',
      'a',
      'abc-123',
      'Fake',
      'fake_agent',
      'fake agent',
      '-x',
      'x-',
      'a--b',
      '',
      'ai:x',
    ]) {
      const inReview = AiReviewSchema.safeParse({
        ...review,
        extraFlags: [{ ...flag, slug }],
      }).success;
      const inAssessment = assessmentFlag(`ai:${slug}`);
      expect(inReview, slug).toBe(inAssessment);
    }
  });
  it("rejects risk 'safe'", () => {
    expect(AiReviewSchema.safeParse({ ...review, suggestedRisk: 'safe' }).success).toBe(false);
  });
});

describe('interfaces', () => {
  it('lets a fake AiAssessor and UrlIntelClient satisfy AnalyzeDeps', async () => {
    const deps: Pick<AnalyzeDeps, 'ai' | 'urlIntel'> = {
      ai: { assess: async () => ({ hitReviews: [], extraFlags: [], claims: [], summary: 'ok' }) },
      urlIntel: {
        inspect: async (urls) =>
          urls.map((input) => ({
            input,
            hops: 0,
            domain: 'x.example',
            shortener: false,
            safeBrowsing: 'unavailable' as const,
          })),
      },
    };
    expect((await deps.urlIntel!.inspect(['https://x.example']))[0]?.domain).toBe('x.example');
    expect(
      (
        await deps.ai!.assess(
          AiRequestSchema.parse({ inputType: 'text', region: 'global', ruleHits: [], links: [] }),
        )
      ).summary,
    ).toBe('ok');
  });
});
