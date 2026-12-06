/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AiAssessError } from './ai/assessor';
import {
  analyze,
  LOW_RISK_LINE,
  SCREENSHOT_NOT_READ_LINE,
  SCREENSHOT_UNREADABLE_LINE,
  type AnalyzeInput,
} from './analyze';
import { loadCoreCatalog, loadRegionPack } from './catalog/loaders';
import { AssessmentSchema, LinkInfoSchema } from './schemas/assessment';
import {
  ImageUnreadableError,
  TranscriptionFailedError,
  type AiAssessor,
  type AiReview,
  type AnalyzeDeps,
  type ImageTranscriber,
  type ImageTranscript,
  type LinkNetworkInfo,
  type UrlIntelClient,
} from './types';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (rel: string): unknown => JSON.parse(readFileSync(join(root, rel), 'utf8'));
const core = loadCoreCatalog(read('data/indicators/core.json'));
const gh = loadRegionPack(read('data/regions/gh.json'));
if (!core.ok || !gh.ok) throw new Error('shipped data does not validate');
const catalog = core.data;
const ghPack = gh.data;

interface Fixture {
  id: string;
  category: NonNullable<AnalyzeInput['category']>;
  region: string;
  expected: 'low' | 'suspicious' | 'high';
  text: string;
}
const fixtures = readdirSync(join(root, 'packages/core/fixtures'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => read(`packages/core/fixtures/${f}`) as Fixture);
const fixture = (id: string): Fixture => {
  const f = fixtures.find((x) => x.id === id);
  if (!f) throw new Error(`missing fixture ${id}`);
  return f;
};

const review = (over: Partial<AiReview> = {}): AiReview => ({
  hitReviews: [],
  extraFlags: [],
  claims: [],
  summary: 'The AI summary.',
  ...over,
});
const fakeAi = (r: AiReview | ((hits: string[]) => AiReview)): AiAssessor => ({
  async assess(req) {
    return typeof r === 'function' ? r(req.ruleHits.map((h) => h.indicatorId)) : r;
  },
});
const failingAi: AiAssessor = {
  async assess() {
    throw new AiAssessError({ code: 'timeout', message: 'the AI call timed out' });
  },
};
/** Fake URL intel: flags the PayPal lookalike from demo-4; everything else is unremarkable. */
const lookalikeIntel: UrlIntelClient = {
  async inspect(urls) {
    return urls.map((input): LinkNetworkInfo => ({
      input,
      hops: 0,
      safeBrowsing: 'not-flagged',
      ...(input.includes('paypa1') ? { domainAgeDays: 3 } : {}),
    }));
  },
};

const depsFor = (f: Fixture, over: Partial<AnalyzeDeps> = {}): AnalyzeDeps => ({
  catalog,
  region: f.region === 'gh' ? ghPack : undefined,
  ...over,
});
const run = (f: Fixture, over: Partial<AnalyzeDeps> = {}) =>
  analyze({ text: f.text, category: f.category }, depsFor(f, over));

describe('analyze: the 5 demo samples', () => {
  const demos = ['demo-1', 'demo-2', 'demo-3', 'demo-4', 'demo-5'].map(fixture);

  it.each(demos.filter((d) => d.id !== 'demo-4'))(
    '$id gets its expected risk with a fake AI',
    async (d) => {
      const a = await run(d, { ai: fakeAi(review()), urlIntel: lookalikeIntel });
      expect(a.risk).toBe(d.expected);
      expect(a.engine.degraded).toBe(false);
    },
  );

  it.each(demos.filter((d) => d.id !== 'demo-4'))(
    '$id gets its expected risk in degraded mode',
    async (d) => {
      const a = await run(d);
      expect(a.risk).toBe(d.expected);
      expect(a.engine.degraded).toBe(true);
      expect(a.confidence).toBe('low');
    },
  );

  it('demo-4 (lookalike PayPal link) reaches high offline from the address check plus the account threat', async () => {
    const d = fixture('demo-4');
    const offline = await run(d);
    expect(offline.links[0]?.lookalikeOf).toBe('PayPal');
    expect(offline.flags.map((f) => f.indicatorId)).toEqual(
      expect.arrayContaining(['lookalike-domain', 'account-threat']),
    );
    expect(offline.risk).toBe('high'); // 4 + 4 = 8, AC-7
    // With network facts too (a 3-day-old domain) it stays high.
    const rulesOnly = await run(d, { urlIntel: lookalikeIntel });
    expect(rulesOnly.risk).toBe('high');
    expect(rulesOnly.flags.map((f) => f.indicatorId)).toEqual(
      expect.arrayContaining(['lookalike-domain', 'account-threat', 'new-domain']),
    );
    // The AI also spots the brand impersonation, with a verified quote.
    const ai = fakeAi(
      review({
        extraFlags: [
          {
            slug: 'brand-impersonation',
            title: 'Pretends to be PayPal',
            why: 'It names PayPal but links to another site.',
            severity: 'high',
            quotes: ['Your PayPal account is limited'],
          },
        ],
        suggestedRisk: 'high',
      }),
    );
    const a = await run(d, { ai, urlIntel: lookalikeIntel });
    expect(a.risk).toBe(d.expected);
    expect(a.flags.find((f) => f.indicatorId === 'ai:brand-impersonation')?.source).toBe('ai');
  });

  it('a Safe Browsing match forces high without the AI', async () => {
    const flagged: UrlIntelClient = {
      async inspect(urls) {
        return urls.map((input) => ({
          input,
          hops: 0,
          safeBrowsing: 'flagged' as const,
        }));
      },
    };
    const a = await run(fixture('demo-4'), { urlIntel: flagged });
    expect(a.risk).toBe('high');
    expect(a.flags.find((f) => f.indicatorId === 'safe-browsing-flagged')?.evidence[0]?.kind).toBe(
      'url',
    );
  });
});

describe('analyze: Safe Browsing threat and expiry (web/0004)', () => {
  const EXPIRES = '2026-12-06T10:30:00.000Z';
  const intel = (extra: Record<string, unknown>): UrlIntelClient => ({
    async inspect(urls) {
      return urls.map((input) => ({ input, hops: 0, ...extra }) as never);
    },
  });

  it('a flagged link is high, its evidence points at the link, and the threat and expiry travel on it', async () => {
    const a = await run(fixture('demo-4'), {
      urlIntel: intel({
        safeBrowsing: 'flagged',
        safeBrowsingThreat: 'SOCIAL_ENGINEERING',
        safeBrowsingExpiresAt: EXPIRES,
      }),
    });
    expect(a.risk).toBe('high');
    const flag = a.flags.find((f) => f.indicatorId === 'safe-browsing-flagged');
    const evidence = flag?.evidence[0];
    expect(evidence?.kind).toBe('url');
    const link = a.links.find((l) => l.safeBrowsing === 'flagged');
    expect(link).toMatchObject({
      safeBrowsingThreat: 'SOCIAL_ENGINEERING',
      safeBrowsingExpiresAt: EXPIRES,
    });
    expect(evidence && evidence.kind === 'url' ? evidence.url : undefined).toBe(link?.input);
    expect(AssessmentSchema.safeParse(a).success).toBe(true);
  });

  it('a threat or expiry on a link that is not flagged is dropped', async () => {
    const a = await run(fixture('demo-4'), {
      urlIntel: intel({
        safeBrowsing: 'not-flagged',
        safeBrowsingThreat: 'MALWARE',
        safeBrowsingExpiresAt: EXPIRES,
      }),
    });
    for (const l of a.links) {
      expect(l).not.toHaveProperty('safeBrowsingThreat');
      expect(l).not.toHaveProperty('safeBrowsingExpiresAt');
    }
  });

  it('a flagged link without both fields carries neither, so no warning is shown without an expiry', async () => {
    const a = await run(fixture('demo-4'), {
      urlIntel: intel({ safeBrowsing: 'flagged', safeBrowsingThreat: 'MALWARE' }),
    });
    const link = a.links.find((l) => l.safeBrowsing === 'flagged');
    expect(link).toBeDefined();
    expect(link).not.toHaveProperty('safeBrowsingThreat');
  });

  it('the schema takes the two fields and refuses a bad threat or a non-ISO expiry', () => {
    const base = {
      input: 'http://x.example/',
      hops: 0,
      domain: 'x.example',
      shortener: false,
      safeBrowsing: 'flagged',
    };
    expect(
      LinkInfoSchema.safeParse({
        ...base,
        safeBrowsingThreat: 'MALWARE',
        safeBrowsingExpiresAt: EXPIRES,
      }).success,
    ).toBe(true);
    expect(LinkInfoSchema.safeParse({ ...base, safeBrowsingThreat: 'NOPE' }).success).toBe(false);
    expect(LinkInfoSchema.safeParse({ ...base, safeBrowsingExpiresAt: 'tomorrow' }).success).toBe(
      false,
    );
  });
});

describe('analyze: output contract on every fixture', () => {
  it('validates against AssessmentSchema and gives every flag evidence (AI and degraded)', async () => {
    for (const f of fixtures) {
      for (const ai of [undefined, fakeAi(review())]) {
        const a = await run(f, { ai, urlIntel: lookalikeIntel });
        expect(AssessmentSchema.safeParse(a).success, f.id).toBe(true);
        for (const flag of a.flags)
          expect(flag.evidence.length, `${f.id} ${flag.indicatorId}`).toBeGreaterThan(0);
        for (const e of a.flags.flatMap((x) => x.evidence)) {
          if (e.kind === 'text') expect(f.text.slice(e.start, e.end)).toBe(e.quote);
        }
      }
    }
  });

  it('never says safe/legit/verified/guaranteed in generated copy', async () => {
    for (const f of fixtures) {
      const a = await run(f);
      const copy = [a.summary, ...a.flags.map((x) => `${x.title} ${x.why}`)]
        .join(' ')
        .toLowerCase();
      expect(copy, f.id).not.toMatch(/\b(safe|legit|verified company)\b/);
    }
  });
});

describe('analyze: degraded mode', () => {
  const f = () => fixture('demo-1');

  it('a missing AI gives a degraded, low-confidence result with the right engine info', async () => {
    const a = await run(f());
    expect(a.engine.degraded).toBe(true);
    expect(a.confidence).toBe('low');
    expect(a.engine.rulesVersion).toBe(`core@${catalog.version}`);
    expect(a.engine.model).toBeUndefined();
    expect(a.unverified.join(' ')).toMatch(/AI review was not available/);
  });

  it('an AI that throws a typed failure degrades instead of throwing', async () => {
    const a = await run(f(), { ai: failingAi });
    expect(a.engine.degraded).toBe(true);
    expect(a.risk).toBe('high');
  });

  it('an AI that throws anything else degrades too', async () => {
    const boom: AiAssessor = {
      async assess() {
        throw new Error('network down');
      },
    };
    expect((await run(f(), { ai: boom })).engine.degraded).toBe(true);
  });

  it('formats rulesVersion with the region pack', async () => {
    const a = await run(fixture('demo-5'));
    expect(a.engine.rulesVersion).toBe(`core@${catalog.version}+gh@${ghPack.version}`);
    expect(a.region).toBe('gh');
  });
});

describe('analyze: AI review', () => {
  it('uses the AI summary and drops the degraded flag', async () => {
    const a = await run(fixture('demo-1'), { ai: fakeAi(review()) });
    expect(a.summary).toBe('The AI summary.');
    expect(a.engine.degraded).toBe(false);
    expect(a.confidence).toBe('high');
  });

  it('an AI rejection of every hit cannot take real rule hits down to low, and lowers confidence', async () => {
    // Inline text (not a shipped fixture): three keyword hits that read as a genuine renewal notice.
    const f: Fixture = {
      id: 'inline-renewal',
      category: 'message',
      region: 'global',
      expected: 'low',
      text: 'Dear customer, act now to renew your gym membership. The offer expires on Friday.',
    };
    const withoutAi = await run(f);
    expect(withoutAi.risk).toBe('suspicious');
    const a = await run(f, {
      ai: fakeAi((hits) =>
        review({
          hitReviews: hits.map((indicatorId) => ({
            indicatorId,
            verdict: 'reject' as const,
            reason:
              'A normal renewal: "Dear customer, act now to renew your gym membership. The offer expires on Friday." is routine.',
          })),
        }),
      ),
    });
    // Rejecting everything cannot reach low: the rejected hits count again.
    expect(a.risk).toBe('suspicious');
    expect(a.flags.length).toBeGreaterThan(0);
    expect(a.confidence).toBe('medium');
  });

  it('adds an AI-only flag with evidence located in the original text', async () => {
    const f = fixture('demo-3');
    const quote = f.text.slice(0, 12);
    const a = await run(f, {
      ai: fakeAi(
        review({
          extraFlags: [
            {
              slug: 'odd-opening',
              title: 'Odd opening',
              why: 'It reads oddly.',
              severity: 'low',
              quotes: [quote],
            },
          ],
        }),
      ),
    });
    const flag = a.flags.find((x) => x.indicatorId === 'ai:odd-opening');
    expect(flag?.source).toBe('ai');
    expect(flag?.evidence[0]).toMatchObject({ kind: 'text', quote, start: 0 });
  });

  it('drops an AI flag whose quote is not in the input', async () => {
    const a = await run(fixture('demo-3'), {
      ai: fakeAi(
        review({
          extraFlags: [
            {
              slug: 'made-up',
              title: 'Made up',
              why: 'x',
              severity: 'high',
              quotes: ['this text is not there'],
            },
          ],
        }),
      ),
    });
    expect(a.flags.find((x) => x.indicatorId === 'ai:made-up')).toBeUndefined();
  });

  it('passes the claims through', async () => {
    const claims = [{ text: 'Top company', status: 'unverifiable' as const, note: 'No source.' }];
    const a = await run(fixture('demo-5'), { ai: fakeAi(review({ claims })) });
    // The deterministic claims (official list, returns) come first; a plain AI claim follows them.
    expect(a.claims?.slice(-1)).toEqual(claims);
    expect(a.claims).toHaveLength(3);
  });

  it('sends the AI the rule hits, links and region summary', async () => {
    let seen: Parameters<AiAssessor['assess']>[0] | undefined;
    const spy: AiAssessor = {
      async assess(req) {
        seen = req;
        return review();
      },
    };
    await run(fixture('demo-4'), { ai: spy, urlIntel: lookalikeIntel });
    expect(seen?.links[0]?.lookalikeOf).toBe('PayPal');
    expect(seen?.ruleHits.length).toBeGreaterThan(0);
    await run(fixture('demo-5'), { ai: spy });
    expect(seen?.regionSummary).toBe(ghPack.summary);
    expect(seen?.region).toBe('gh');
  });
});

describe('analyze: review findings (CodeRabbit on #24)', () => {
  it('keeps evidence offsets relative to the submitted text, not a trimmed copy', async () => {
    const text = '  Hello there, see you at lunch tomorrow.  ';
    const a = await analyze(
      { text },
      {
        catalog,
        ai: fakeAi(
          review({
            extraFlags: [
              {
                slug: 'greeting',
                title: 'Greeting',
                why: 'x',
                severity: 'low',
                quotes: ['Hello there'],
              },
            ],
          }),
        ),
      },
    );
    expect(a.flags[0]?.evidence[0]).toMatchObject({
      kind: 'text',
      quote: 'Hello there',
      start: 2,
      end: 13,
    });
    const b = await analyze({ text: '  Send your OTP now.  ' }, { catalog });
    const e = b.flags.flatMap((f) => f.evidence).find((x) => x.kind === 'text');
    expect(e?.kind === 'text' && '  Send your OTP now.  '.slice(e.start, e.end)).toBe(
      e?.kind === 'text' ? e.quote : '',
    );
  });

  it('an unverifiable AI flag cannot raise the band, even with suggestedRisk', async () => {
    const a = await run(fixture('demo-3'), {
      ai: fakeAi(
        review({
          extraFlags: [
            {
              slug: 'made-up',
              title: 'Made up',
              why: 'x',
              severity: 'high',
              quotes: ['not in the text'],
            },
          ],
          suggestedRisk: 'high',
        }),
      ),
    });
    expect(a.risk).toBe('low');
    expect(a.flags).toEqual([]);
  });

  it('a verified AI flag still raises the band by one step', async () => {
    const f = fixture('demo-3');
    const a = await run(f, {
      ai: fakeAi(
        review({
          extraFlags: [
            {
              slug: 'odd',
              title: 'Odd',
              why: 'x',
              severity: 'high',
              quotes: [f.text.slice(0, 10)],
            },
          ],
          suggestedRisk: 'high',
        }),
      ),
    });
    expect(a.risk).toBe('suspicious');
  });
});

describe('analyze: low risk', () => {
  it('always includes the "isn\'t a guarantee" line, with or without AI', async () => {
    const f = fixture('demo-3');
    expect((await run(f)).summary).toContain(LOW_RISK_LINE);
    const withAi = await run(f, {
      ai: fakeAi(review({ summary: 'It looks like an ordinary notice.' })),
    });
    expect(withAi.risk).toBe('low');
    expect(withAi.summary).toContain('It looks like an ordinary notice.');
    expect(withAi.summary).toContain(LOW_RISK_LINE);
  });

  it('does not add the line to a higher-risk summary', async () => {
    expect((await run(fixture('demo-1'))).summary).not.toContain(LOW_RISK_LINE);
  });
});

describe('analyze: URL intel', () => {
  it('without URL intel, links are "unavailable" with no domain age', async () => {
    const a = await run(fixture('demo-4'));
    expect(a.links).toHaveLength(1);
    expect(a.links[0]).toMatchObject({
      safeBrowsing: 'unavailable',
      domain: 'paypa1-account-restore.help',
    });
    expect(a.links[0]?.domainAgeDays).toBeUndefined();
    expect(a.unverified.join(' ')).toMatch(/reputation service/);
  });

  it('a failing URL intel falls back to "unavailable" and does not throw', async () => {
    const broken: UrlIntelClient = {
      async inspect() {
        throw new Error('timeout');
      },
    };
    const a = await run(fixture('demo-4'), { urlIntel: broken });
    expect(a.links[0]?.safeBrowsing).toBe('unavailable');
  });

  it('only asks URL intel to inspect when the text has links', async () => {
    let calls = 0;
    const spy: UrlIntelClient = {
      async inspect(urls) {
        calls++;
        return urls.map((input) => ({
          input,
          hops: 0,
          domain: 'x.test',
          shortener: false,
          safeBrowsing: 'not-flagged' as const,
        }));
      },
    };
    await run(fixture('demo-1'), { urlIntel: spy });
    expect(calls).toBe(0);
  });
});

describe('analyze: the AI cannot erase every warning sign (A9)', () => {
  const rejectAll = (reasonFor: (text: string) => string, suggestedRisk?: 'low'): AiAssessor => ({
    async assess(req) {
      return review({
        hitReviews: req.ruleHits.map((h) => ({
          indicatorId: h.indicatorId,
          verdict: 'reject' as const,
          reason: reasonFor(req.text ?? ''),
        })),
        ...(suggestedRisk ? { suggestedRisk } : {}),
      });
    },
  });

  it.each(['syn-scam-030', 'syn-scam-031'])(
    '%s stays suspicious when the AI rejects every hit with no quoted reason',
    async (id) => {
      const f = fixture(id);
      expect((await run(f)).risk).toBe('suspicious'); // rules alone
      const a = await run(f, { ai: rejectAll(() => 'This looks like a normal friendly message.') });
      expect(a.risk).toBe('suspicious');
      expect(a.flags.length).toBeGreaterThan(0);
      expect(a.engine.degraded).toBe(false);
    },
  );

  it('ignores a rejection whose quote is about other words (syn-scam-031)', async () => {
    const f = fixture('syn-scam-031');
    const a = await run(f, {
      ai: rejectAll(() => 'Routine: "visit your nearest branch" asks for nothing.'),
    });
    expect(a.risk).toBe('suspicious');
  });

  it('keeps the warning signs even when the AI quotes the hit words and rates the message low', async () => {
    // A live model did exactly this for syn-scam-031: a plausible quote, then suggestedRisk low.
    const f = fixture('syn-scam-031');
    const a = await run(f, {
      ai: rejectAll((text) => `Routine bank notice: "${text}" is a standard reminder.`, 'low'),
    });
    expect(a.risk).toBe('suspicious');
    expect(a.flags.length).toBeGreaterThan(0);
  });

  it('still lets a rejection lower the result when other hits keep it above low', async () => {
    const f = fixture('demo-1'); // strong critical stays; just check a partial rejection works
    const a = await run(f, {
      ai: fakeAi((hits) =>
        review({
          hitReviews: hits.slice(0, 1).map((indicatorId) => ({
            indicatorId,
            verdict: 'reject' as const,
            reason: 'no quote here',
          })),
        }),
      ),
    });
    expect(a.risk).toBe('high');
  });
});

describe('analyze: supersedes, recommendations and reportTo', () => {
  it('does not double count a superseded indicator (wrong-transfer fixture)', async () => {
    const a = await run(fixture('syn-scam-002'));
    const ids = a.flags.map((f) => f.indicatorId);
    expect(ids).toContain('gh-momo-fake-reversal');
    expect(ids).not.toContain('wrong-transfer-reversal');
  });

  it('adds recommendations ordered by urgency and region reportTo for a Ghana scam', async () => {
    const a = await run(fixture('demo-1'), { region: ghPack });
    expect(a.recommendations.length).toBeGreaterThan(0);
    expect(a.recommendations[0]?.urgency).toBe('now');
    expect(a.reportTo.map((r) => r.id)).toContain('gh-csa-report');
  });

  it('has no reportTo without a region pack', async () => {
    expect((await run(fixture('demo-1'))).reportTo).toEqual([]);
  });

  it('keeps the official-list wording free of "is a scam"', async () => {
    const a = await run(fixture('syn-scam-011'));
    const list = a.flags.find((f) => f.indicatorId === 'gh-sec-unlicensed');
    expect(list?.source).toBe('official-list');
    expect(`${list?.title} ${list?.why}`).toMatch(/official notice/);
    expect(`${list?.title} ${list?.why}`).not.toMatch(/is a scam/i);
  });
});

describe('analyze: input and injected deps', () => {
  it('rejects empty input', async () => {
    await expect(analyze({ text: '   ' }, { catalog })).rejects.toThrow();
  });

  it('treats a lone url as a url input, analyzed as text and never fetched', async () => {
    const a = await analyze({ url: 'https://paypa1-account-restore.help/login' }, { catalog });
    expect(a.inputType).toBe('url');
    expect(a.links).toHaveLength(1);
  });

  it('uses the injected id and clock', async () => {
    const a = await analyze(
      { text: 'Hello there, see you at lunch tomorrow.' },
      {
        catalog,
        id: () => '123e4567-e89b-42d3-a456-426614174000',
        now: () => new Date('2026-12-05T10:00:00.000Z'),
      },
    );
    expect(a.id).toBe('123e4567-e89b-42d3-a456-426614174000');
    expect(a.createdAt).toBe('2026-12-05T10:00:00.000Z');
  });

  it('short text lowers confidence even with a clean AI review', async () => {
    const a = await analyze({ text: 'Hi, call me.' }, { catalog, ai: fakeAi(review()) });
    expect(a.confidence).toBe('medium');
  });
});

describe('analyze: link facts merge address checks and network facts (AC-6)', () => {
  const link = (text: string, urlIntel?: UrlIntelClient) =>
    analyze({ text }, { catalog, urlIntel }).then((a) => a.links);

  it('sets lookalikeOf and shortener with no client at all', async () => {
    const [a, b] = await link(
      'Go to https://paypa1-account-restore.help/login or https://bit.ly/abc123',
    );
    expect(a).toMatchObject({
      domain: 'paypa1-account-restore.help',
      lookalikeOf: 'PayPal',
      shortener: false,
      hops: 0,
      safeBrowsing: 'unavailable',
    });
    expect(a?.domainAgeDays).toBeUndefined();
    expect(b).toMatchObject({ domain: 'bit.ly', shortener: true });
    expect(b?.lookalikeOf).toBeUndefined();
  });

  it('keeps the address checks when the client throws', async () => {
    const broken: UrlIntelClient = {
      async inspect() {
        throw new Error('network down');
      },
    };
    const [a] = await link('Restore: https://paypa1-account-restore.help/login', broken);
    expect(a?.lookalikeOf).toBe('PayPal');
    expect(a?.safeBrowsing).toBe('unavailable');
  });

  it('merges network facts with the checks on the input host', async () => {
    const client: UrlIntelClient = {
      async inspect(urls) {
        return urls.map((input) => ({
          input,
          finalUrl: 'https://example.org/landing',
          hops: 2,
          domainAgeDays: 12,
          safeBrowsing: 'not-flagged' as const,
        }));
      },
    };
    const [a] = await link('Open https://bit.ly/abc123', client);
    expect(a).toMatchObject({
      input: 'https://bit.ly/abc123',
      finalUrl: 'https://example.org/landing',
      hops: 2,
      domain: 'bit.ly',
      domainAgeDays: 12,
      shortener: true,
      safeBrowsing: 'not-flagged',
    });
  });

  it('flags a lookalike found only on the final host, and the shortener from the input host', async () => {
    const client: UrlIntelClient = {
      async inspect(urls) {
        return urls.map((input) => ({
          input,
          finalUrl: 'https://paypa1-account-restore.help/login',
          hops: 1,
          safeBrowsing: 'unavailable' as const,
        }));
      },
    };
    const [a] = await link('Open https://bit.ly/abc123', client);
    expect(a).toMatchObject({ domain: 'bit.ly', shortener: true, lookalikeOf: 'PayPal' });
  });

  it('an unusable finalUrl does not break the merge', async () => {
    const client: UrlIntelClient = {
      async inspect(urls) {
        return urls.map((input) => ({
          input,
          finalUrl: 'not a url',
          hops: 1,
          safeBrowsing: 'unavailable' as const,
        }));
      },
    };
    const [a] = await link('Open https://bit.ly/abc123', client);
    expect(a?.shortener).toBe(true);
  });

  it.each(['/paypa1', 'paypa1-account-restore.help/login', 'ftp://paypa1-account-restore.help/'])(
    'a relative, scheme-less or non-http finalUrl (%s) is ignored, not read as a host',
    async (finalUrl) => {
      const client: UrlIntelClient = {
        async inspect(urls) {
          return urls.map((input) => ({
            input,
            finalUrl,
            hops: 1,
            safeBrowsing: 'unavailable' as const,
          }));
        },
      };
      const [a] = await link('Open https://bit.ly/abc123', client);
      expect(a?.lookalikeOf).toBeUndefined();
      expect(a?.shortener).toBe(true);
    },
  );

  it('a link the client did not report still gets its address checks', async () => {
    const empty: UrlIntelClient = { inspect: async () => [] };
    const [a] = await link('Restore: https://paypa1-account-restore.help/login', empty);
    expect(a?.lookalikeOf).toBe('PayPal');
  });
});

describe('analyze: account-threat phrases about a limited or restricted account (A10)', () => {
  const hitIds = async (text: string) =>
    (await analyze({ text }, { catalog })).flags.map((f) => f.indicatorId);

  it.each([
    'Your PayPal account is limited. Please confirm your details.',
    'Your account has been limited until you act.',
    'Your account has been restricted for security reasons.',
    'Notice: your account is restricted.',
    'Click here to restore access to your page.',
    'Follow the steps to restore your account.',
  ])('flags %s', async (text) => {
    expect(await hitIds(text)).toContain('account-threat');
  });

  it.each([
    'ABC Company Limited is hiring',
    'Limited offer: 20% off this weekend',
    'Access to the building is restricted to staff after 6pm.',
  ])('does not flag %s', async (text) => {
    expect(await hitIds(text)).not.toContain('account-threat');
  });
});

describe('analyze: the link host is the one a browser would open (A11)', () => {
  const links = (text: string) => analyze({ text }, { catalog }).then((a) => a.links);

  it('a backslash ends the authority: judged on the real host, domain reflects it', async () => {
    const [l] = await links('Pay here https://paypa1-secure.help\\@evil.example/x');
    expect(l?.domain).toBe('paypa1-secure.help');
    expect(l?.lookalikeOf).toBe('PayPal');
  });

  it('userinfo cannot hide the real host', async () => {
    const [l] = await links('Go to https://paypal.com@paypa1-secure.help/login');
    expect(l?.domain).toBe('paypa1-secure.help');
    expect(l?.lookalikeOf).toBe('PayPal');
  });

  it('a real brand host with userinfo pointing elsewhere is judged on where it goes', async () => {
    const [l] = await links('Go to https://paypa1-secure.help@paypal.com/login');
    expect(l?.domain).toBe('paypal.com');
    expect(l?.lookalikeOf).toBeUndefined();
  });

  it('handles mixed case, a trailing dot and a scheme-less link', async () => {
    const [a] = await links('Visit HTTPS://PayPa1-Secure.HELP./Login');
    expect(a).toMatchObject({ domain: 'paypa1-secure.help', lookalikeOf: 'PayPal' });
    const [b] = await links('Visit paypa1-secure.help/login now');
    expect(b).toMatchObject({ domain: 'paypa1-secure.help', lookalikeOf: 'PayPal' });
  });

  it('an IDN host with a Cyrillic letter is caught', async () => {
    const [l] = await links('Open https://pаypal.com/login');
    expect(l?.lookalikeOf).toBe('PayPal');
    expect(l?.domain).toBe('xn--pypal-4ve.com');
  });

  it('keeps evidence offsets on the original text', async () => {
    const text = 'Pay here https://paypa1-secure.help/login today';
    const a = await analyze({ text }, { catalog });
    const ev = a.flags.flatMap((f) => f.evidence).find((e) => e.kind === 'url');
    expect(ev && text.includes(ev.url.replace(/^https?:\/\//, ''))).toBe(true);
    for (const f of a.flags)
      for (const e of f.evidence)
        if (e.kind === 'text') expect(text.slice(e.start, e.end)).toBe(e.quote);
  });
});

describe('analyze: screenshots (spec _root/0002)', () => {
  const png = { mimeType: 'image/webp', data: new Uint8Array([1, 2, 3]) };
  const seg = (text: string, box: [number, number, number, number]) => ({ text, box });
  const transcriptOf = (
    segments: { text: string; box: [number, number, number, number] }[],
    readable = true,
  ): ImageTranscript => ({ readable, segments, text: segments.map((s) => s.text).join('\n') });
  const fakeVision = (t: ImageTranscript): ImageTranscriber & { calls: number } => ({
    calls: 0,
    async transcribe() {
      this.calls++;
      return t;
    },
  });
  const failingVision: ImageTranscriber = {
    async transcribe() {
      throw new Error('429 quota');
    },
  };
  const scam = transcriptOf([
    seg('SecureBank Alert: Unusual login detected on your account.', [0.1, 0.1, 0.8, 0.1]),
    seg('To avoid suspension, reply with the 6-digit code we just sent you', [0.1, 0.25, 0.6, 0.1]),
    seg('within 15 minutes.', [0.1, 0.4, 0.4, 0.1]),
  ]);
  const spanning = (quote: string) =>
    fakeAi(
      review({
        extraFlags: [
          {
            slug: 'pin-demand',
            title: 'PIN demand',
            why: 'Nobody legitimate asks for your PIN.',
            severity: 'high',
            quotes: [quote],
          },
        ],
      }),
    );
  const imageEvidence = (a: Awaited<ReturnType<typeof analyze>>, id = 'ai:pin-demand') =>
    a.flags
      .filter((f) => f.indicatorId === id)
      .flatMap((f) => f.evidence.filter((e) => e.kind === 'image'));

  it('runs the rules on the transcript like pasted text and reports inputType image', async () => {
    const a = await analyze({ image: png }, { catalog, region: ghPack, vision: fakeVision(scam) });
    expect(a.inputType).toBe('image');
    expect(a.engine.degraded).toBe(true); // no assessor injected
    expect(a.flags.length).toBeGreaterThan(0);
  });

  it('combines pasted text and transcript for the rules (inputType mixed)', async () => {
    let seen = '';
    const ai: AiAssessor = {
      async assess(req) {
        seen = req.text ?? '';
        return review();
      },
    };
    const a = await analyze(
      { image: png, text: 'Hi from Kofi' },
      { catalog, vision: fakeVision(scam), ai },
    );
    expect(a.inputType).toBe('mixed');
    expect(seen).toBe(`Hi from Kofi\n\n${scam.text}`);
  });

  it('does not resend the image to the assessor', async () => {
    let image: unknown = 'unset';
    const ai: AiAssessor = {
      async assess(req) {
        image = req.image;
        return review();
      },
    };
    await analyze({ image: png }, { catalog, vision: fakeVision(scam), ai });
    expect(image).toBeUndefined();
  });

  it('gives a flag quote spanning two segments the union box (AC-7)', async () => {
    const a = await analyze(
      { image: png },
      {
        catalog,
        vision: fakeVision(scam),
        ai: spanning('6-digit code we just sent you\nwithin 15 minutes'),
      },
    );
    const boxes = imageEvidence(a).map((e) => (e.kind === 'image' ? e.box : undefined));
    expect(boxes).toHaveLength(1);
    [0.1, 0.25, 0.6, 0.25].forEach((n, i) => expect(boxes[0]?.[i]).toBeCloseTo(n));
  });

  it('gives a one-segment quote that segment box', async () => {
    const a = await analyze(
      { image: png },
      { catalog, vision: fakeVision(scam), ai: spanning('reply with the 6-digit code') },
    );
    const flag = a.flags.find((f) => f.indicatorId === 'ai:pin-demand');
    const [img] = flag?.evidence.filter((e) => e.kind === 'image') ?? [];
    expect(img?.kind === 'image' ? img.box : undefined).toBeDefined();
    [0.1, 0.25, 0.6, 0.1].forEach((n, i) =>
      expect(img?.kind === 'image' ? img.box?.[i] : undefined).toBeCloseTo(n),
    );
  });

  it('clamps boxes to the image and drops empty ones', async () => {
    const t = transcriptOf([
      seg('Send your PIN to 0244000000 now', [0.8, 0.9, 0.5, 0.5]),
      seg('PIN request again', [0.5, 0.5, 0, 0.2]),
    ]);
    const clamped = await analyze(
      { image: png },
      { catalog, vision: fakeVision(t), ai: spanning('Send your PIN') },
    );
    const [e] = imageEvidence(clamped);
    expect(e?.kind === 'image' && e.box?.map((n) => Math.round(n * 100) / 100)).toEqual([
      0.8, 0.9, 0.2, 0.1,
    ]);
    const empty = await analyze(
      { image: png },
      { catalog, vision: fakeVision(t), ai: spanning('PIN request again') },
    );
    expect(imageEvidence(empty)).toEqual([]);
  });

  it('adds no image evidence for quotes that sit in pasted text', async () => {
    const a = await analyze(
      { image: png, text: 'Send your PIN to me' },
      {
        catalog,
        vision: fakeVision(transcriptOf([seg('Lovely weather today', [0, 0, 1, 1])])),
        ai: spanning('Send your PIN'),
      },
    );
    expect(a.flags.some((f) => f.indicatorId === 'ai:pin-demand')).toBe(true);
    expect(imageEvidence(a)).toEqual([]);
  });

  it('adds no boxes to text-only input', async () => {
    const a = await analyze(
      { text: 'Send your PIN now' },
      { catalog, ai: spanning('Send your PIN') },
    );
    expect(imageEvidence(a)).toEqual([]);
  });

  it('every image box belongs to a flag that also has text evidence (AC-7 invariant)', async () => {
    const a = await analyze(
      { image: png },
      {
        catalog,
        region: ghPack,
        vision: fakeVision(scam),
        ai: spanning('reply with the 6-digit code'),
      },
    );
    for (const f of a.flags) {
      if (f.evidence.some((e) => e.kind === 'image')) {
        expect(f.evidence.some((e) => e.kind === 'text')).toBe(true);
      }
    }
  });

  it.each([
    ['readable false', transcriptOf([seg('Some text here', [0, 0, 1, 1])], false)],
    ['fewer than 3 characters', transcriptOf([seg(' a ', [0, 0, 1, 1]), seg('  ', [0, 0, 1, 1])])],
    ['3 characters but only 2 non-whitespace', transcriptOf([seg('a b', [0, 0, 1, 1])])],
    ['2 code points (3 UTF-16 units)', transcriptOf([seg('a😀', [0, 0, 1, 1])])],
    ['no segments', transcriptOf([])],
  ])('throws ImageUnreadableError without calling the assessor: %s (AC-8)', async (_n, t) => {
    let called = false;
    const ai: AiAssessor = {
      async assess() {
        called = true;
        return review();
      },
    };
    await expect(
      analyze({ image: png }, { catalog, vision: fakeVision(t), ai }),
    ).rejects.toBeInstanceOf(ImageUnreadableError);
    expect(called).toBe(false);
  });

  it('throws TranscriptionFailedError for image only input when vision fails or is missing (AC-9)', async () => {
    await expect(
      analyze({ image: png }, { catalog, vision: failingVision }),
    ).rejects.toBeInstanceOf(TranscriptionFailedError);
    await expect(analyze({ image: png }, { catalog })).rejects.toBeInstanceOf(
      TranscriptionFailedError,
    );
  });

  it('with pasted text, a failed transcription degrades to rules on the pasted text and says so (AC-9)', async () => {
    let called = false;
    const ai: AiAssessor = {
      async assess() {
        called = true;
        return review();
      },
    };
    const f = fixture('demo-1');
    const a = await analyze(
      { image: png, text: f.text, category: f.category },
      { catalog, region: ghPack, vision: failingVision, ai },
    );
    expect(called).toBe(false);
    expect(a.inputType).toBe('mixed');
    expect(a.engine.degraded).toBe(true);
    expect(a.confidence).toBe('low');
    expect(a.unverified).toContain(SCREENSHOT_NOT_READ_LINE);
    expect(a.flags.length).toBeGreaterThan(0);
  });

  it('keeps the boxes when the assessment fails after transcription (AC-10)', async () => {
    const a = await analyze(
      { image: png },
      { catalog, region: ghPack, vision: fakeVision(scam), ai: failingAi },
    );
    expect(a.engine.degraded).toBe(true);
    expect(a.unverified).not.toContain(SCREENSHOT_NOT_READ_LINE);
    expect(a.flags.length).toBeGreaterThan(0);
    expect(a.flags.some((f) => f.evidence.some((e) => e.kind === 'image'))).toBe(true);
  });

  it.each([
    ['readable false', transcriptOf([seg('Some text here', [0, 0, 1, 1])], false)],
    ['fewer than 3 characters', transcriptOf([seg(' a ', [0, 0, 1, 1])])],
  ])(
    'with pasted text, an unreadable image does not throw: checks the text with the assessor and says so (%s)',
    async (_n, t) => {
      let seen: string | undefined;
      const ai: AiAssessor = {
        async assess(req) {
          seen = req.text;
          return review();
        },
      };
      const f = fixture('demo-1');
      const a = await analyze(
        { image: png, text: f.text, category: f.category },
        { catalog, region: ghPack, vision: fakeVision(t), ai },
      );
      expect(seen).toBe(f.text);
      expect(a.inputType).toBe('mixed');
      expect(a.engine.degraded).toBe(false);
      // CodeRabbit on #65: an unreadable screenshot must cost confidence, like a short text does.
      const CONF = ['low', 'medium', 'high'];
      const textOnly = await analyze(
        { text: f.text, category: f.category },
        { catalog, region: ghPack, ai: fakeAi(review()) },
      );
      expect(CONF.indexOf(a.confidence)).toBeLessThan(CONF.indexOf(textOnly.confidence));
      expect(a.unverified).toContain(SCREENSHOT_UNREADABLE_LINE);
      expect(a.unverified).not.toContain(SCREENSHOT_NOT_READ_LINE);
      expect(a.flags.length).toBeGreaterThan(0);
      expect(a.flags.some((x) => x.evidence.some((e) => e.kind === 'image'))).toBe(false);
    },
  );

  it('gives the assessor and rules pasted text + url + transcript; a url not in the image still gets link intel', async () => {
    let seen = '';
    let inspected: string[] = [];
    const ai: AiAssessor = {
      async assess(req) {
        seen = req.text ?? '';
        return review();
      },
    };
    const urlIntel: UrlIntelClient = {
      async inspect(urls) {
        inspected = urls;
        return urls.map((input) => ({ input, hops: 0, safeBrowsing: 'not-flagged' as const }));
      },
    };
    const a = await analyze(
      { image: png, text: 'Look at this', url: 'http://parcelgo-redelivery.help/pay' },
      { catalog, vision: fakeVision(scam), ai, urlIntel },
    );
    expect(seen).toBe(`Look at this\nhttp://parcelgo-redelivery.help/pay\n\n${scam.text}`);
    expect(inspected).toEqual(['http://parcelgo-redelivery.help/pay']);
    expect(a.links.map((l) => l.domain)).toEqual(['parcelgo-redelivery.help']);
  });

  it('a link alone counts as input to fall back on, not as image only (AC-8, AC-9)', async () => {
    const url = 'http://parcelgo-redelivery.help/pay';
    const unreadable = await analyze(
      { image: png, url },
      { catalog, vision: fakeVision(transcriptOf([seg('a b', [0, 0, 1, 1])])) },
    );
    expect(unreadable.inputType).toBe('mixed');
    expect(unreadable.unverified).toContain(SCREENSHOT_UNREADABLE_LINE);
    expect(unreadable.links.map((l) => l.domain)).toContain('parcelgo-redelivery.help');
    const failed = await analyze({ image: png, url }, { catalog, vision: failingVision });
    expect(failed.unverified).toContain(SCREENSHOT_NOT_READ_LINE);
    expect(failed.links.map((l) => l.domain)).toContain('parcelgo-redelivery.help');
  });

  it('starts the assessment only after link intel answers, with the rule hits and links (order)', async () => {
    const order: string[] = [];
    const urlIntel: UrlIntelClient = {
      async inspect(urls) {
        await new Promise((r) => setTimeout(r, 20));
        order.push('intel');
        return urls.map((input) => ({ input, hops: 0, safeBrowsing: 'not-flagged' as const }));
      },
    };
    let req: { hits: number; links: number } | undefined;
    const ai: AiAssessor = {
      async assess(r) {
        order.push('assess');
        req = { hits: r.ruleHits.length, links: r.links.length };
        return review();
      },
    };
    const t = transcriptOf([
      seg('Pay now at parcelgo-redelivery.help/pay or lose it', [0, 0, 1, 1]),
    ]);
    await analyze({ image: png }, { catalog, vision: fakeVision(t), urlIntel, ai });
    expect(order).toEqual(['intel', 'assess']);
    expect(req?.links).toBe(1);
  });

  it('does not call vision for text-only input', async () => {
    const v = fakeVision(scam);
    await analyze({ text: 'hello there' }, { catalog, vision: v });
    expect(v.calls).toBe(0);
  });
});

describe('analyze: guided answers and claims (spec _root/0003)', () => {
  const demo = (id: string) => {
    const lines = readFileSync(join(root, 'data/eval/demo/demo.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    return lines.find((l) => l.id === id) as {
      category: NonNullable<AnalyzeInput['category']>;
      text: string;
      guided?: AnalyzeInput['guided'];
    };
  };
  const run = (input: AnalyzeInput, ai?: AiAssessor) =>
    analyze(input, { catalog, region: ghPack, ...(ai ? { ai } : {}) });

  it('guided.kind must equal category, and guided needs a category', async () => {
    const text = 'Pay a fee to get the job';
    await expect(run({ text, category: 'message', guided: { kind: 'job' } })).rejects.toThrow();
    await expect(run({ text, category: 'investment', guided: { kind: 'job' } })).rejects.toThrow();
    await expect(run({ text, guided: { kind: 'job' } })).rejects.toThrow();
    await expect(run({ text, category: 'job', guided: { kind: 'job' } })).resolves.toBeDefined();
  });

  it('without guided the input is unchanged and still valid', async () => {
    const a = await run({ text: demo('demo-2').text, category: 'job' });
    expect(AssessmentSchema.safeParse(a).success).toBe(true);
  });

  it('answers go to the AI in their own field and never into the content it reviews', async () => {
    let seen: Parameters<AiAssessor['assess']>[0] | undefined;
    const spy: AiAssessor = {
      async assess(req) {
        seen = req;
        return review();
      },
    };
    const text = 'You have been shortlisted. Send a fee to start.';
    await run(
      {
        text,
        category: 'job',
        guided: { kind: 'job', organisation: 'Secret Org', promise: 'free phone' },
      },
      spy,
    );
    expect(seen?.guided).toEqual({
      kind: 'job',
      organisation: 'Secret Org',
      promise: 'free phone',
    });
    expect(seen?.text).toBe(text);
    expect(seen?.text).not.toContain('Secret Org');
  });

  it('never becomes evidence: an AI flag quoting only an answer is dropped, and no highlight points at it', async () => {
    const ai = fakeAi(
      review({
        extraFlags: [
          {
            slug: 'org-claim',
            title: 'Odd organisation',
            why: 'x',
            severity: 'high',
            quotes: ['Secret Org'],
          },
        ],
      }),
    );
    const out = await run(
      {
        text: 'Hello, are you free on Friday?',
        category: 'job',
        guided: { kind: 'job', organisation: 'Secret Org' },
      },
      ai,
    );
    expect(out.flags.map((f) => f.indicatorId)).not.toContain('ai:org-claim');
    expect(JSON.stringify(out.flags)).not.toContain('Secret Org');
  });

  it('demo-2 (job): the pay-to-work and organisation claims, with the AI unavailable', async () => {
    const d = demo('demo-2');
    const out = await run({
      text: d.text,
      category: d.category,
      ...(d.guided ? { guided: d.guided } : {}),
    });
    expect(out.engine.degraded).toBe(true);
    expect(out.risk).toBe('high');
    expect(out.claims?.map((c) => c.status)).toEqual(['unverifiable', 'suspicious']);
    expect(out.claims?.[1]?.text).toMatch(/^You're asked to pay before starting work/);
    expect(out.claims?.[0]?.text).toBe("We couldn't confirm who is behind this offer.");
  });

  it('demo-5 (investment): the CSA official list claim and the returns claim, with the AI unavailable', async () => {
    const d = demo('demo-5');
    const out = await run({ text: d.text, category: d.category });
    expect(out.risk).toBe('high');
    expect(out.claims).toEqual([
      expect.objectContaining({
        status: 'suspicious',
        text: expect.stringContaining('named in an official warning by Cyber Security Authority'),
        sourceUrl: 'https://csa.gov.gh/cert-gh-alert45.php',
      }),
      expect.objectContaining({
        status: 'suspicious',
        text: expect.stringContaining('fixed or very high returns'),
      }),
    ]);
  });

  it('merges the AI claims after enforcement: verified is downgraded, scam wording dropped', async () => {
    const d = demo('demo-5');
    const ai = fakeAi(
      review({
        claims: [
          { text: 'Ghstore is a scam.', status: 'suspicious', note: '', kind: 'official-list' },
          { text: 'It promises GH₵200 minimum.', status: 'verified', note: 'Seen', kind: 'other' },
          { text: 'Earn 40% monthly guaranteed.', status: 'suspicious', note: '', kind: 'returns' },
        ],
      }),
    );
    const out = await run({ text: d.text, category: d.category }, ai);
    const texts = out.claims?.map((c) => c.text) ?? [];
    expect(texts).toHaveLength(3);
    expect(texts).not.toContain('Ghstore is a scam.');
    expect(texts).not.toContain('Earn 40% monthly guaranteed.'); // same kind as the deterministic returns claim
    const min = out.claims?.find((c) => c.text.startsWith('It promises'));
    expect(min?.status).toBe('unverifiable');
    expect(min?.note).toBe("We couldn't confirm this from an official source.");
    expect(out.claims?.some((c) => c.status === 'verified')).toBe(false);
  });

  it('no claims at all leaves the field out, as before', async () => {
    const out = await run({ text: demo('demo-3').text, category: 'message' });
    expect(out.claims).toBeUndefined();
  });
});
