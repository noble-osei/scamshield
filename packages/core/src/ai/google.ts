import { generateText, NoObjectGeneratedError, Output } from 'ai';
import { AiSchemaError, createAiAssessor, type GenerateFn, type SafeAiAssessor } from './assessor';
import {
  assertModelConfig,
  createLanguageModel,
  providerOptionsFor,
  type AiModelConfig,
} from './provider';

/** The real SDK call for either provider (AI SDK 7: `generateText` + `Output.object`). Kept out of assessor.ts so tests stay offline. */
export function createGenerate(config: AiModelConfig): GenerateFn {
  assertModelConfig(config, 'createGenerate');
  const model = createLanguageModel(config);
  const providerOptions = providerOptionsFor(config);
  return async ({ instructions, prompt, image, schema, abortSignal }) => {
    const began = Date.now();
    try {
      const { output, usage } = await generateText({
        model,
        instructions,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              ...(image
                ? [{ type: 'file' as const, mediaType: image.mimeType, data: image.data }]
                : []),
            ],
          },
        ],
        output: Output.object({ schema }),
        abortSignal,
        ...(providerOptions ? { providerOptions } : {}),
        ...(config.maxRetries !== undefined ? { maxRetries: config.maxRetries } : {}),
      });
      config.onUsage?.({
        inputTokens: usage?.inputTokens,
        outputTokens: usage?.outputTokens,
        ms: Date.now() - began,
      });
      return output;
    } catch (err) {
      if (NoObjectGeneratedError.isInstance(err)) throw new AiSchemaError();
      throw err;
    }
  };
}

export interface GoogleGenerateConfig {
  apiKey: string;
  /** Model id from the AI_MODEL env var. Never defaulted in code. */
  model: string;
  /** SDK-level retries. Unset keeps the SDK default (2); the eval sets 0 and retries itself. */
  maxRetries?: number;
}

/** The Gemini call. Kept for callers that predate the provider factory. */
export function createGoogleGenerate(config: GoogleGenerateConfig): GenerateFn {
  return createGenerate({ provider: 'google', ...config });
}

export interface CreateAssessorOptions {
  primary: AiModelConfig;
  /** One extra call on another model (and provider) after a provider error; see `createAiAssessor`. */
  fallback?: AiModelConfig;
  /** indicatorId -> catalog `llmHint` (see `buildLlmHints`). */
  hints?: Readonly<Record<string, string>>;
  /** Defaults to 10 s, shared by both calls. */
  timeoutMs?: number;
}

/**
 * The only place core touches `ai` and the provider packages. Takes explicit arguments only: core
 * never reads process.env. The caller (apps/web) reads AI_PROVIDER / AI_MODEL / the keys and decides
 * whether to create an assessor at all (no assessor => degraded mode).
 */
export function createAssessor(options: CreateAssessorOptions): SafeAiAssessor {
  return createAiAssessor({
    generate: createGenerate(options.primary),
    provider: options.primary.provider,
    ...(options.fallback
      ? {
          fallbackGenerate: createGenerate(options.fallback),
          fallbackProvider: options.fallback.provider,
        }
      : {}),
    hints: options.hints,
    timeoutMs: options.timeoutMs,
  });
}

export interface CreateGoogleAssessorOptions extends GoogleGenerateConfig {
  /** indicatorId -> catalog `llmHint` (see `buildLlmHints`). */
  hints?: Readonly<Record<string, string>>;
  /** Defaults to 10 s. */
  timeoutMs?: number;
}

/** Gemini only, no fallback: the pre-factory entry point. */
export function createGoogleAssessor(options: CreateGoogleAssessorOptions): SafeAiAssessor {
  if (!options.apiKey.trim()) throw new TypeError('createGoogleAssessor: apiKey is required');
  if (!options.model.trim()) throw new TypeError('createGoogleAssessor: model is required');
  return createAssessor({
    primary: { provider: 'google', apiKey: options.apiKey, model: options.model },
    hints: options.hints,
    timeoutMs: options.timeoutMs,
  });
}
