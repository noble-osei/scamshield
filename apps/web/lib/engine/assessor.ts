import {
  AiAssessError,
  buildLlmHints,
  createAiAssessor,
  createGoogleGenerate,
  type AiAssessor,
  type AiFailureCode,
} from '@scamshield/core';
import { catalog } from './catalog';

/** The AI gets 6 s so a degraded answer still lands inside the 8 s p95 budget (spec web/0001). */
export const AI_TIMEOUT_MS = 6000;

export type AiOutcome = AiFailureCode | 'none' | 'off';

type Env = Readonly<Record<string, string | undefined>>;

let warned = false;
let cached: { assessor: AiAssessor | undefined } | undefined;

/**
 * Builds the assessor from env. Returns `undefined` when AI is not configured, and the route then
 * answers in degraded mode. `maxRetries: 0` keeps it to exactly one provider call: the route never
 * retries the AI (AC-6), and the SDK's own default would retry 429/503 up to twice.
 */
export function getAssessor(env?: Env): AiAssessor | undefined {
  if (!env && cached) return cached.assessor;
  const source = env ?? process.env;
  const apiKey = source.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  const model = source.AI_MODEL?.trim();
  let assessor: AiAssessor | undefined;
  if (source.AI_PROVIDER === 'google' && apiKey && model) {
    assessor = createAiAssessor({
      generate: createGoogleGenerate({ apiKey, model, maxRetries: 0 }),
      hints: buildLlmHints(catalog),
      timeoutMs: AI_TIMEOUT_MS,
    });
  } else if (!warned) {
    warned = true;
    console.warn(JSON.stringify({ route: 'analyze', warning: 'ai_not_configured' }));
  }
  if (!env) cached = { assessor };
  return assessor;
}

/** Test seam: forget the cached assessor and the one time warning. */
export function resetAssessorCache(): void {
  cached = undefined;
  warned = false;
}

export interface TrackedAssessor {
  ai: AiAssessor | undefined;
  /** `none` when the AI answered, `off` when none is configured, else core's failure code. */
  outcome(): AiOutcome;
}

/** Per request wrapper: records why the AI failed, then rethrows so `analyze()` still degrades. */
export function trackAssessor(base: AiAssessor | undefined): TrackedAssessor {
  if (!base) return { ai: undefined, outcome: () => 'off' };
  let state: AiOutcome = 'none';
  return {
    ai: {
      async assess(req) {
        try {
          return await base.assess(req);
        } catch (err) {
          state = err instanceof AiAssessError ? err.code : 'provider';
          throw err;
        }
      },
    },
    outcome: () => state,
  };
}
