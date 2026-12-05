import { describe, expect, it } from 'vitest';
import type { Scoring } from '../schemas/catalog';
import type { AiReview, RuleHit } from '../types';
import { MIN_CONFIDENT_TEXT_LENGTH, rejectionIsSupported, score, type ScoreContext } from './score';

const scoring: Scoring = {
  weights: { critical: 10, high: 4, medium: 2, low: 1 },
  thresholds: { high: 7, suspicious: 3 },
  rules: [],
};

const hit = (
  id: string,
  severity: RuleHit['severity'],
  matchedFeatures: string[] = [],
  source: RuleHit['source'] = 'rule',
): RuleHit => ({
  indicatorId: id,
  severity,
  weight: scoring.weights[severity],
  source,
  evidence: [{ kind: 'text', quote: id, start: 0, end: id.length }],
  matchedKeywords: [id],
  matchedFeatures,
});
/** A STRONG critical hit: a strong feature is in its evidence. */
const strong = (id: string) => hit(id, 'critical', ['requests_secret_code']);
/** A WEAK critical hit: keyword-only. */
const weak = (id: string) => hit(id, 'critical');

const review = (over: Partial<AiReview> = {}): AiReview => ({
  hitReviews: [],
  extraFlags: [],
  claims: [],
  summary: 'ok',
  ...over,
});
const verifiedFlag = {
  slug: 'extra',
  title: 't',
  why: 'w',
  severity: 'low' as const,
  quotes: ['q'],
};

/** A healthy context: long text, AI present, not degraded. */
const ok = (over: Partial<ScoreContext> = {}): ScoreContext => ({
  degraded: false,
  textLength: 200,
  aiReview: review(),
  ...over,
});
const run = (hits: RuleHit[], ctx: ScoreContext = ok(), s: Scoring = scoring) =>
  score(hits, ctx, s);

describe('score: weight bands (from catalog scoring)', () => {
  it.each([
    ['no hits', [], 0, 'low'],
    ['2 → low', [hit('a', 'low'), hit('b', 'low')], 2, 'low'],
    ['one medium (2) → low', [hit('a', 'medium')], 2, 'low'],
    ['3 → suspicious', [hit('a', 'medium'), hit('b', 'low')], 3, 'suspicious'],
    ['one high (4) → suspicious', [hit('a', 'high')], 4, 'suspicious'],
    ['6 → suspicious', [hit('a', 'high'), hit('b', 'medium')], 6, 'suspicious'],
    ['7 → high', [hit('a', 'high'), hit('b', 'medium'), hit('c', 'low')], 7, 'high'],
    ['8 → high', [hit('a', 'high'), hit('b', 'high')], 8, 'high'],
  ] as const)('%s', (_name, hits, sum, risk) => {
    const r = run([...hits]);
    expect(r.weightSum).toBe(sum);
    expect(r.risk).toBe(risk);
  });

  it('takes thresholds and weights from the catalog, not from constants', () => {
    const custom: Scoring = {
      weights: { critical: 10, high: 5, medium: 3, low: 1 },
      thresholds: { high: 20, suspicious: 5 },
      rules: [],
    };
    const r = run([hit('a', 'high'), hit('b', 'high')], ok(), custom);
    expect(r.weightSum).toBe(10);
    expect(r.risk).toBe('suspicious'); // would be 'high' with the shipped thresholds
    expect(run([hit('a', 'high')], ok(), custom).risk).toBe('suspicious');
    expect(run([hit('a', 'medium')], ok(), custom).risk).toBe('low');
  });

  it('never returns anything but low | suspicious | high', () => {
    for (const hits of [[], [hit('a', 'critical')], [hit('a', 'low')]]) {
      expect(['low', 'suspicious', 'high']).toContain(run(hits).risk);
    }
  });
});

describe('score: critical override (strong critical)', () => {
  const lowWeights: Scoring = { ...scoring, weights: { critical: 1, high: 1, medium: 1, low: 1 } };

  it('any strong critical → high regardless of weights', () => {
    expect(run([strong('c')], ok(), lowWeights).risk).toBe('high');
  });

  it.each(['requests_secret_code', 'payment_request', 'safe_browsing_match'])(
    'a critical hit with %s is strong',
    (feature) => {
      expect(run([hit('c', 'critical', [feature])], ok(), lowWeights).risk).toBe('high');
    },
  );

  it('an official-list critical match is strong (spec §4: forces high)', () => {
    const list = hit('gh-sec-unlicensed', 'critical', [], 'official-list');
    const rejecting = ok({
      aiReview: review({
        hitReviews: [{ indicatorId: 'gh-sec-unlicensed', verdict: 'reject', reason: 'r' }],
      }),
    });
    const r = run([list], rejecting);
    expect(r.risk).toBe('high');
    expect(r.keptDespiteRejection).toHaveLength(1);
  });

  it('keeps a strong critical hit even when the AI rejects it, and says so', () => {
    const r = run(
      [strong('c')],
      ok({
        aiReview: review({
          hitReviews: [{ indicatorId: 'c', verdict: 'reject', reason: 'delivery only' }],
        }),
      }),
    );
    expect(r.risk).toBe('high');
    expect(r.confirmed.map((h) => h.indicatorId)).toEqual(['c']);
    expect(r.keptDespiteRejection.map((h) => h.indicatorId)).toEqual(['c']);
    expect(r.rejected).toEqual([]);
    expect(r.confidence).toBe('medium'); // dropped one step for the disagreement
    expect(r.confidenceReasons).toContain('ai-rules-disagree');
  });
});

describe('score: weak critical hits (spec §5 "Critical strength")', () => {
  const verdict = (id: string, v: 'confirm' | 'reject') =>
    ok({ aiReview: review({ hitReviews: [{ indicatorId: id, verdict: v, reason: 'r' }] }) });
  const verdictsFor = (
    supersedes: Map<string, string[]>,
    verdicts: Array<[string, 'confirm' | 'reject']>,
  ) =>
    ok({
      supersedes,
      aiReview: review({
        hitReviews: verdicts.map(([indicatorId, v]) => ({ indicatorId, verdict: v, reason: 'r' })),
      }),
    });

  it('count at the high weight and do not force high on their own', () => {
    const r = run([weak('c')]);
    expect(r.weightSum).toBe(scoring.weights.high);
    expect(r.risk).toBe('suspicious');
    expect(r.downgraded).toEqual(['c']);
    expect(r.confirmed[0]).toMatchObject({ severity: 'high', weight: scoring.weights.high });
  });

  it('use the catalog high weight, not a constant', () => {
    const custom: Scoring = { ...scoring, weights: { critical: 10, high: 5, medium: 2, low: 1 } };
    expect(run([weak('c')], ok(), custom).weightSum).toBe(5);
  });

  it('stay at the high weight in degraded mode', () => {
    const r = run([weak('c')], { degraded: true, textLength: 200 });
    expect(r.weightSum).toBe(scoring.weights.high);
    expect(r.risk).toBe('suspicious');
  });

  it('context features (job_context) do not make a critical hit strong', () => {
    expect(run([hit('c', 'critical', ['job_context'])]).risk).toBe('suspicious');
  });

  it('can be rejected by the AI, like any non-critical hit', () => {
    // A second hit keeps the result above low, so the low floor does not put 'c' back.
    const r = run([weak('c'), hit('m', 'medium'), hit('l', 'low')], verdict('c', 'reject'));
    expect(r.rejected.map((h) => h.indicatorId)).toEqual(['c']);
    expect(r.keptDespiteRejection).toEqual([]);
    expect(r.risk).toBe('suspicious');
    expect(r.confidence).toBe('medium'); // the disagreement still lowers confidence
  });

  it('regain critical strength when the AI explicitly confirms them → high', () => {
    const r = run([weak('c')], verdict('c', 'confirm'));
    expect(r.risk).toBe('high');
    expect(r.downgraded).toEqual([]);
    expect(r.confirmed[0]?.severity).toBe('critical');
  });

  it('stay downgraded when the AI says nothing about them', () => {
    expect(run([weak('c')], ok({ aiReview: review() })).risk).toBe('suspicious');
  });

  it('stack with other hits at the high weight (4 + 4 = 8 → high)', () => {
    expect(run([weak('c'), hit('a', 'high')]).risk).toBe('high');
  });

  it('an AI confirmation of a superseded critical hit carries over to the surviving hit', () => {
    const supersedes = new Map([['gh', ['core']]]);
    const r = run([weak('core'), weak('gh')], verdictsFor(supersedes, [['core', 'confirm']]));
    expect(r.confirmed.map((h) => h.indicatorId)).toEqual(['gh']);
    expect(r.risk).toBe('high');
    expect(r.downgraded).toEqual([]);
  });

  it('confirming a superseded NON-critical hit does not make the surviving critical hit regain strength', () => {
    const supersedes = new Map([['gh', ['core']]]);
    const r = run(
      [hit('core', 'high'), weak('gh')],
      verdictsFor(supersedes, [['core', 'confirm']]),
    );
    expect(r.risk).toBe('suspicious');
    expect(r.downgraded).toEqual(['gh']);
  });

  it('a rejection of the superseded critical hit does not count as a confirmation', () => {
    const supersedes = new Map([['gh', ['core']]]);
    const r = run([weak('core'), weak('gh')], verdictsFor(supersedes, [['core', 'reject']]));
    expect(r.risk).toBe('suspicious');
  });

  it('a superseding hit that absorbs a strong hit becomes strong', () => {
    const supersedes = new Map([['gh', ['core']]]);
    const r = run([strong('core'), weak('gh')], ok({ supersedes }));
    expect(r.confirmed.map((h) => h.indicatorId)).toEqual(['gh']);
    expect(r.risk).toBe('high');
  });
});

describe('score: AI rejection of non-critical hits', () => {
  it('computes the band without rejected hits (and may lower the result)', () => {
    const hits = [hit('a', 'high'), hit('b', 'high')];
    expect(run(hits).risk).toBe('high');
    const r = run(
      hits,
      ok({
        aiReview: review({
          hitReviews: [{ indicatorId: 'b', verdict: 'reject', reason: 'genuine bank notice' }],
        }),
      }),
    );
    expect(r.rejected.map((h) => h.indicatorId)).toEqual(['b']);
    expect(r.weightSum).toBe(4);
    expect(r.risk).toBe('suspicious');
    expect(r.confidence).toBe('medium');
  });

  it('confirm verdicts and verdicts for unknown ids change nothing', () => {
    const r = run(
      [hit('a', 'high')],
      ok({
        aiReview: review({
          hitReviews: [
            { indicatorId: 'a', verdict: 'confirm', reason: 'yes' },
            { indicatorId: 'zzz', verdict: 'reject', reason: 'n/a' },
          ],
        }),
      }),
    );
    expect(r.risk).toBe('suspicious');
    expect(r.confidence).toBe('high');
  });
});

describe('score: AI can only raise, by one band, with verified evidence', () => {
  const raise = (to: AiReview['suggestedRisk'], flags = [verifiedFlag]) =>
    ok({ aiReview: review({ suggestedRisk: to, extraFlags: flags }) });

  it('low → suspicious (not straight to high)', () => {
    const r = run([], raise('high'));
    expect(r.risk).toBe('suspicious');
    expect(r.aiRaised).toBe(true);
  });

  it('suspicious → high', () => {
    expect(run([hit('a', 'high')], raise('high')).risk).toBe('high');
    expect(run([hit('a', 'high')], raise('suspicious')).risk).toBe('suspicious');
  });

  it('needs a verified extra flag', () => {
    const r = run([hit('a', 'high')], raise('high', []));
    expect(r.risk).toBe('suspicious');
    expect(r.aiRaised).toBe(false);
  });

  it('never lowers the band', () => {
    expect(run([hit('a', 'high'), hit('b', 'high')], raise('low')).risk).toBe('high');
    expect(run([hit('a', 'high')], raise('low')).risk).toBe('suspicious');
  });

  it('cannot raise past high', () => {
    expect(run([strong('c')], raise('high')).risk).toBe('high');
  });

  it('a raise does not cancel a rejection: rejections still lower first', () => {
    const r = run(
      [hit('a', 'high'), hit('b', 'high')],
      ok({
        aiReview: review({
          hitReviews: [{ indicatorId: 'b', verdict: 'reject', reason: 'r' }],
          suggestedRisk: 'high',
          extraFlags: [verifiedFlag],
        }),
      }),
    );
    expect(r.risk).toBe('high'); // 4 → suspicious, raised one band
    expect(r.aiRaised).toBe(true);
  });
});

describe('score: confidence', () => {
  it('starts high', () => {
    expect(run([hit('a', 'high')]).confidence).toBe('high');
  });

  it('drops one step for short text (< 60 chars), but not at exactly 60', () => {
    expect(run([], ok({ textLength: MIN_CONFIDENT_TEXT_LENGTH - 1 })).confidence).toBe('medium');
    expect(run([], ok({ textLength: MIN_CONFIDENT_TEXT_LENGTH })).confidence).toBe('high');
    expect(run([], ok({ textLength: undefined })).confidence).toBe('high'); // not applicable
  });

  it('drops one step for an unreadable image (flag or AI report)', () => {
    expect(run([], ok({ imageUnreadable: true })).confidence).toBe('medium');
    expect(run([], ok({ aiReview: review({ imageReadable: false }) })).confidence).toBe('medium');
    expect(run([], ok({ aiReview: review({ imageReadable: true }) })).confidence).toBe('high');
  });

  it('drops one step when the AI and rules disagree', () => {
    const r = run(
      [hit('a', 'high'), hit('b', 'high')],
      ok({
        aiReview: review({
          hitReviews: [{ indicatorId: 'a', verdict: 'reject', reason: 'r' }],
        }),
      }),
    );
    expect(r.confidence).toBe('medium');
  });

  it('stacks down to low and never below', () => {
    const r = run(
      [hit('a', 'high')],
      ok({
        textLength: 10,
        imageUnreadable: true,
        aiReview: review({ hitReviews: [{ indicatorId: 'a', verdict: 'reject', reason: 'r' }] }),
      }),
    );
    expect(r.confidence).toBe('low');
    expect(r.confidenceReasons).toEqual(['short-text', 'image-unreadable', 'ai-rules-disagree']);
  });

  it('degraded always forces low', () => {
    expect(run([], { degraded: true, textLength: 500 }).confidence).toBe('low');
    expect(run([strong('c')], { degraded: true, textLength: 500 }).confidence).toBe('low');
    expect(run([], ok({ degraded: true })).confidenceReasons).toContain('degraded');
  });
});

describe('score: supersedes', () => {
  const supersedes = new Map([['gh', ['core']]]);

  it('counts a superseded pair once', () => {
    const r = run([hit('core', 'high'), hit('gh', 'high')], ok({ supersedes }));
    expect(r.weightSum).toBe(4);
    expect(r.risk).toBe('suspicious');
    expect(r.confirmed.map((h) => h.indicatorId)).toEqual(['gh']);
  });

  it('keeps the superseded hit when the AI rejected the superseding one', () => {
    const r = run(
      [hit('core', 'high'), hit('gh', 'high')],
      ok({
        supersedes,
        aiReview: review({ hitReviews: [{ indicatorId: 'gh', verdict: 'reject', reason: 'r' }] }),
      }),
    );
    expect(r.confirmed.map((h) => h.indicatorId)).toEqual(['core']);
    expect(r.weightSum).toBe(4);
  });

  it('a superseding critical absorbs a critical without ever dropping the critical outcome', () => {
    const r = run([strong('core'), strong('gh')], ok({ supersedes }));
    expect(r.risk).toBe('high');
    expect(r.confirmed).toHaveLength(1);
  });
});

describe("rejectionIsSupported: a rejection must quote the hit's own words", () => {
  const text = 'Dear customer, please visit your nearest branch to update your profile.';
  const at = (needle: string): RuleHit => {
    const start = text.indexOf(needle);
    return {
      ...hit('x', 'high'),
      evidence: [{ kind: 'text', quote: needle, start, end: start + needle.length }],
    };
  };
  const profile = at('update your profile');

  it('accepts a quote that covers the words that triggered the hit', () => {
    expect(
      rejectionIsSupported(
        'Routine: "to update your profile" is a normal reminder.',
        text,
        profile,
      ),
    ).toBe(true);
    expect(
      rejectionIsSupported(
        'Routine: “Visit Your Nearest Branch To Update Your Profile”.',
        text,
        profile,
      ),
    ).toBe(true);
  });
  it('refuses no quote, a too short quote, a quote not in the text, or a quote about other words', () => {
    expect(rejectionIsSupported('Looks innocent and friendly.', text, profile)).toBe(false);
    expect(rejectionIsSupported('Only "of" is quoted.', text, profile)).toBe(false);
    expect(rejectionIsSupported('It says "send money to us" which is fine.', text, profile)).toBe(
      false,
    );
    expect(
      rejectionIsSupported('Fine: "visit your nearest branch" asks for nothing.', text, profile),
    ).toBe(false);
  });
  it('takes a rejection at face value with no text (image only)', () => {
    expect(rejectionIsSupported('Looks innocent.', undefined, profile)).toBe(true);
  });
  it('a mixed text and link hit is not supported by a quote of the link alone', () => {
    const t = 'Restore access: https://paypa1-account.help/login now';
    const mixed: RuleHit = {
      ...hit('m', 'high'),
      evidence: [
        { kind: 'text', quote: 'Restore access', start: 0, end: 14 },
        { kind: 'url', url: 'https://paypa1-account.help/login', part: 'domain', detail: 'd' },
      ],
    };
    expect(rejectionIsSupported('A known site: "paypa1-account.help/login".', t, mixed)).toBe(
      false,
    );
    expect(rejectionIsSupported('Polite: "Restore access" is routine.', t, mixed)).toBe(true);
  });
  it('a link only hit needs a quote that is part of the link', () => {
    const urlOnly: RuleHit = {
      ...hit('u', 'high'),
      evidence: [
        { kind: 'url', url: 'https://paypa1-account.help/login', part: 'domain', detail: 'd' },
      ],
    };
    const t = 'Restore access: https://paypa1-account.help/login now';
    expect(rejectionIsSupported('Looks innocent.', t, urlOnly)).toBe(false);
    expect(rejectionIsSupported('Fine: "Restore access" is polite.', t, urlOnly)).toBe(false);
    expect(rejectionIsSupported('A known site: "paypa1-account.help/login".', t, urlOnly)).toBe(
      true,
    );
  });
});

describe('score: an AI rejection without a quoted reason is ignored', () => {
  const text = 'Dear customer, we can talk on Telegram about a side business.';
  const hitAt = (id: string, severity: RuleHit['severity'], needle: string): RuleHit => {
    const start = text.indexOf(needle);
    return {
      ...hit(id, severity),
      evidence: [{ kind: 'text', quote: needle, start, end: start + needle.length }],
    };
  };
  const chat = (id: string, severity: RuleHit['severity'] = 'high') =>
    hitAt(id, severity, 'talk on Telegram');
  const reviewing = (...reviews: { id: string; reason: string }[]) =>
    ok({
      text,
      aiReview: review({
        hitReviews: reviews.map((r) => ({
          indicatorId: r.id,
          verdict: 'reject' as const,
          reason: r.reason,
        })),
      }),
    });
  const good = 'Casual: "talk on Telegram" between friends.';

  it('keeps the hit, the band and the record of the ignored rejection', () => {
    const r = run([chat('a')], reviewing({ id: 'a', reason: 'It reads like a friendly chat.' })); // 4 → suspicious
    expect(r.risk).toBe('suspicious');
    expect(r.confirmed.map((h) => h.indicatorId)).toEqual(['a']);
    expect(r.rejected).toEqual([]);
    expect(r.unsupportedRejections.map((h) => h.indicatorId)).toEqual(['a']);
    expect(r.confidenceReasons).toContain('ai-rules-disagree');
  });

  it('honours a rejection that quotes the hit words while other hits keep the band above low', () => {
    const hits = [chat('a'), hitAt('b', 'high', 'side business')]; // 8 → high
    const r = run(hits, reviewing({ id: 'a', reason: good }));
    expect(r.risk).toBe('suspicious'); // only b (4) counts
    expect(r.rejected.map((h) => h.indicatorId)).toEqual(['a']);
    expect(r.unsupportedRejections).toEqual([]);
  });

  it('even a well quoted rejection cannot take a suspicious result down to low (the floor)', () => {
    const r = run([chat('a')], reviewing({ id: 'a', reason: good }));
    expect(r.risk).toBe('suspicious');
    expect(r.confirmed.map((h) => h.indicatorId)).toEqual(['a']);
    expect(r.rejected).toEqual([]);
    expect(r.unsupportedRejections.map((h) => h.indicatorId)).toEqual(['a']);
    expect(r.confidenceReasons).toContain('ai-rules-disagree');
  });

  it('the floor holds even when the AI says suggestedRisk low', () => {
    const ctx = ok({
      text,
      aiReview: review({
        suggestedRisk: 'low',
        hitReviews: [{ indicatorId: 'a', verdict: 'reject', reason: good }],
      }),
    });
    expect(run([chat('a')], ctx).risk).toBe('suspicious');
  });

  it('ignores a quote that is in the text but about other words', () => {
    const r = run([chat('a')], reviewing({ id: 'a', reason: 'Fine: "Dear customer" is polite.' }));
    expect(r.risk).toBe('suspicious');
    expect(r.unsupportedRejections).toHaveLength(1);
  });

  it('cannot erase every warning sign: all hits rejected without quotes still counts', () => {
    const hits = [chat('a', 'medium'), hitAt('b', 'low', 'side business')]; // 3 → suspicious
    const r = run(
      hits,
      reviewing({ id: 'a', reason: 'innocent' }, { id: 'b', reason: 'innocent' }),
    );
    expect(r.risk).toBe('suspicious');
  });

  it('a good rejection for one hit does not rescue the unquoted one', () => {
    const hits = [chat('a'), hitAt('b', 'high', 'side business')]; // 8 → high
    const r = run(hits, reviewing({ id: 'a', reason: good }, { id: 'b', reason: 'innocent' }));
    expect(r.risk).toBe('suspicious'); // only b (4) counts
    expect(r.confirmed.map((h) => h.indicatorId)).toEqual(['b']);
  });

  it('keeps the first pass ignored rejections when the floor puts the rest back', () => {
    // a (low, unquoted) ignored in pass one; b (high, well quoted) honoured, leaving low -> floor.
    const hits = [hitAt('a', 'low', 'side business'), chat('b')];
    const r = run(hits, reviewing({ id: 'a', reason: 'innocent' }, { id: 'b', reason: good }));
    expect(r.risk).toBe('suspicious');
    expect(r.unsupportedRejections.map((h) => h.indicatorId).sort()).toEqual(['a', 'b']);
  });

  it('a strong critical is still kept despite a rejection', () => {
    const c: RuleHit = { ...strong('c'), evidence: chat('c').evidence };
    const r = run([c], reviewing({ id: 'c', reason: good }));
    expect(r.risk).toBe('high');
    expect(r.keptDespiteRejection.map((h) => h.indicatorId)).toEqual(['c']);
    expect(r.unsupportedRejections).toEqual([]);
  });
});
