import { describe, expect, it } from 'vitest';
import type { Scoring } from '../schemas/catalog';
import type { AiReview, RuleHit } from '../types';
import { MIN_CONFIDENT_TEXT_LENGTH, score, type ScoreContext } from './score';

const scoring: Scoring = {
  weights: { critical: 10, high: 4, medium: 2, low: 1 },
  thresholds: { high: 7, suspicious: 3 },
  rules: [],
};

const hit = (id: string, severity: RuleHit['severity']): RuleHit => ({
  indicatorId: id,
  severity,
  weight: scoring.weights[severity],
  source: 'rule',
  evidence: [{ kind: 'text', quote: id, start: 0, end: id.length }],
  matchedKeywords: [id],
  matchedFeatures: [],
});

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

describe('score: critical override', () => {
  it('any confirmed critical → high regardless of weights', () => {
    const lowWeights: Scoring = {
      ...scoring,
      weights: { critical: 1, high: 1, medium: 1, low: 1 },
    };
    expect(run([hit('c', 'critical')], ok(), lowWeights).risk).toBe('high');
  });

  it('keeps a critical hit even when the AI rejects it, and says so', () => {
    const r = run(
      [hit('c', 'critical')],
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
    expect(run([hit('c', 'critical')], raise('high')).risk).toBe('high');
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
      [hit('a', 'high')],
      ok({
        aiReview: review({ hitReviews: [{ indicatorId: 'a', verdict: 'reject', reason: 'r' }] }),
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
    expect(run([hit('c', 'critical')], { degraded: true, textLength: 500 }).confidence).toBe('low');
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
    const r = run([hit('core', 'critical'), hit('gh', 'critical')], ok({ supersedes }));
    expect(r.risk).toBe('high');
    expect(r.confirmed).toHaveLength(1);
  });
});
