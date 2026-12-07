import {
  AiAssessError,
  buildLlmHints,
  createAssessor,
  type AiAssessor,
  type AiFailureCode,
  type AiModelConfig,
  type AiProviderName,
} from '@scamshield/core';
import { catalog } from './catalog';

/** The AI gets 6 s so a degraded answer still lands inside the 8 s p95 budget (spec web/0001). */
export const AI_TIMEOUT_MS = 6000;
/** An image check runs transcription (4 s), then link intel, then a 4.5 s assessment inside 15 s (spec _root/0002 AC-11). */
export const IMAGE_AI_TIMEOUT_MS = 4500;

export type AiOutcome = AiFailureCode | 'none' | 'off';

type Env = Readonly<Record<string, string | undefined>>;

const KEY_VAR: Record<AiProviderName, string> = {
  google: 'GOOGLE_GENERATIVE_AI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
};

const providerOf = (value: string | undefined): AiProviderName | undefined =>
  value === 'google' || value === 'anthropic' ? value : undefined;

export interface AiConfig {
  primary: AiModelConfig;
  /** One extra call on another model (and provider) after a provider error. */
  fallback?: AiModelConfig;
}

/**
 * Reads the AI settings once for both the assessor and the screenshot read. Main: `AI_PROVIDER`,
 * `AI_MODEL` and that provider's key. Fallback: `AI_FALLBACK_MODEL` on `AI_FALLBACK_PROVIDER`
 * (unset: the same provider as the main one). A model whose key or model id is missing is not
 * configured; when only the main one is missing, the fallback answers alone. `undefined` when
 * neither is configured (the route then degrades). Models are never defaulted.
 */
export function resolveAiConfig(source: Env): AiConfig | undefined {
  const build = (providerValue: string | undefined, modelValue: string | undefined) => {
    const provider = providerOf(providerValue?.trim());
    const model = modelValue?.trim();
    const apiKey = provider ? source[KEY_VAR[provider]]?.trim() : undefined;
    // The SDK's own retries stay off: core makes the one controlled fallback or retry.
    return provider && model && apiKey
      ? ({ provider, model, apiKey, maxRetries: 0 } satisfies AiModelConfig)
      : undefined;
  };
  const primary = build(source.AI_PROVIDER, source.AI_MODEL);
  const fallback = build(
    source.AI_FALLBACK_PROVIDER?.trim() || source.AI_PROVIDER,
    source.AI_FALLBACK_MODEL,
  );
  if (primary) return { primary, ...(fallback ? { fallback } : {}) };
  return fallback ? { primary: fallback } : undefined;
}

let warned = false;
const cached = new Map<number, AiAssessor | undefined>();

/**
 * Builds the assessor from env. Returns `undefined` when AI is not configured, and the route then
 * answers in degraded mode. `maxRetries: 0` keeps it to exactly one provider call: the route never
 * retries the AI (AC-6), and the SDK's own default would retry 429/503 up to twice.
 */
export function getAssessor(env?: Env, timeoutMs: number = AI_TIMEOUT_MS): AiAssessor | undefined {
  if (!env && cached.has(timeoutMs)) return cached.get(timeoutMs);
  const source = env ?? process.env;
  const config = resolveAiConfig(source);
  let assessor: AiAssessor | undefined;
  if (config) {
    assessor = createAssessor({
      ...config,
      hints: buildLlmHints(catalog),
      timeoutMs,
    });
  } else if (!warned) {
    warned = true;
    console.warn(JSON.stringify({ route: 'analyze', warning: 'ai_not_configured' }));
  }
  if (!env) cached.set(timeoutMs, assessor);
  return assessor;
}

/** Test seam: forget the cached assessor and the one time warning. */
export function resetAssessorCache(): void {
  cached.clear();
  warned = false;
}

export interface TrackedAssessor {
  ai: AiAssessor | undefined;
  /** `none` when the AI answered, `off` when none is configured, else core's failure code. */
  outcome(): AiOutcome;
  /** The provider's HTTP status when the call failed with one (e.g. 503). */
  status(): number | undefined;
}

/** Per request wrapper: records why the AI failed, then rethrows so `analyze()` still degrades. */
export function trackAssessor(base: AiAssessor | undefined): TrackedAssessor {
  if (!base) return { ai: undefined, outcome: () => 'off', status: () => undefined };
  let state: AiOutcome = 'none';
  let status: number | undefined;
  return {
    ai: {
      async assess(req, observer) {
        try {
          return await base.assess(req, observer);
        } catch (err) {
          state = err instanceof AiAssessError ? err.code : 'provider';
          status = err instanceof AiAssessError ? err.status : undefined;
          throw err;
        }
      },
    },
    outcome: () => state,
    status: () => status,
  };
}
