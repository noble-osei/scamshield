import { describe, expect, it } from 'vitest';
import { createGoogleAssessor } from './google';

// Live smoke test: never runs in CI. Needs AI_LIVE_TEST=1 plus the env from .env.example.
const env = process.env;
const enabled =
  env.AI_LIVE_TEST === '1' &&
  env.AI_PROVIDER === 'google' &&
  Boolean(env.AI_MODEL) &&
  Boolean(env.GOOGLE_GENERATIVE_AI_API_KEY);

describe.skipIf(!enabled)('AI assessor (live)', () => {
  it('returns a schema-valid review for a PIN-phishing message', async () => {
    const ai = createGoogleAssessor({
      apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY ?? '',
      model: env.AI_MODEL ?? '',
    });
    const text = 'URGENT: your MoMo is blocked. Send your PIN to 0244000000 to unblock.';
    const review = await ai.assess({
      text,
      inputType: 'text',
      category: 'message',
      region: 'gh',
      ruleHits: [
        {
          indicatorId: 'credential-request',
          severity: 'critical',
          weight: 10,
          source: 'rule',
          evidence: [{ kind: 'text', quote: 'Send your PIN', start: 38, end: 51 }],
          matchedKeywords: ['pin'],
          matchedFeatures: [],
        },
      ],
      links: [],
    });
    expect(review.summary.length).toBeGreaterThan(0);
    for (const f of review.extraFlags) {
      for (const q of f.quotes) expect(text.toLowerCase()).toContain(q.toLowerCase());
    }
  }, 20_000);
});
