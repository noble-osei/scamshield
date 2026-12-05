import type { CoreCatalog, RegionPack } from '../schemas/catalog';
import type { AiAssessor } from '../types';
import { createAiAssessor } from './assessor';
import { createGoogleGenerate } from './google';

export interface AiEnv {
  AI_PROVIDER?: string | undefined;
  AI_MODEL?: string | undefined;
  GOOGLE_GENERATIVE_AI_API_KEY?: string | undefined;
}

/** indicatorId -> llmHint for every indicator in the catalog (and the region pack, if any). */
export function buildLlmHints(catalog: CoreCatalog, region?: RegionPack): Record<string, string> {
  const hints: Record<string, string> = {};
  for (const i of [...catalog.indicators, ...(region?.indicators ?? [])]) {
    if (i.llmHint) hints[i.id] = i.llmHint;
  }
  return hints;
}

/**
 * Builds the real assessor from env, or returns undefined (=> degraded mode) when the provider,
 * model or key is missing. Only `AI_PROVIDER=google` is supported. No model id is defaulted.
 */
export function createAiAssessorFromEnv(
  env: AiEnv,
  hints?: Readonly<Record<string, string>>,
): AiAssessor | undefined {
  const provider = env.AI_PROVIDER?.trim();
  const model = env.AI_MODEL?.trim();
  const apiKey = env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (provider !== 'google' || !model || !apiKey) return undefined;
  return createAiAssessor({ generate: createGoogleGenerate({ apiKey, model }), hints });
}
