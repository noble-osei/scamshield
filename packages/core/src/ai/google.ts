import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateText, NoObjectGeneratedError, Output } from 'ai';
import { AiSchemaError, createAiAssessor, type GenerateFn, type SafeAiAssessor } from './assessor';

export interface GoogleGenerateConfig {
  apiKey: string;
  /** Model id from the AI_MODEL env var. Never defaulted in code. */
  model: string;
  /** SDK-level retries. Unset keeps the SDK default (2); the eval sets 0 and retries itself. */
  maxRetries?: number;
}

/** The real SDK call (AI SDK 7: `generateText` + `Output.object`). Kept out of assessor.ts so tests stay offline. */
export function createGoogleGenerate(config: GoogleGenerateConfig): GenerateFn {
  const google = createGoogleGenerativeAI({ apiKey: config.apiKey });
  return async ({ instructions, prompt, image, schema, abortSignal }) => {
    try {
      const { output } = await generateText({
        model: google(config.model),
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
        ...(config.maxRetries !== undefined ? { maxRetries: config.maxRetries } : {}),
      });
      return output;
    } catch (err) {
      if (NoObjectGeneratedError.isInstance(err)) throw new AiSchemaError();
      throw err;
    }
  };
}

export interface CreateGoogleAssessorOptions extends GoogleGenerateConfig {
  /** indicatorId -> catalog `llmHint` (see `buildLlmHints`). */
  hints?: Readonly<Record<string, string>>;
  /** Defaults to 10 s. */
  timeoutMs?: number;
}

/**
 * The only place core touches `ai` / `@ai-sdk/google`. Takes explicit arguments only: core never
 * reads process.env. The caller (apps/web) reads AI_PROVIDER / AI_MODEL / the key and decides
 * whether to create an assessor at all (no assessor => degraded mode).
 */
export function createGoogleAssessor(options: CreateGoogleAssessorOptions): SafeAiAssessor {
  if (!options.apiKey.trim()) throw new TypeError('createGoogleAssessor: apiKey is required');
  if (!options.model.trim()) throw new TypeError('createGoogleAssessor: model is required');
  return createAiAssessor({
    generate: createGoogleGenerate({ apiKey: options.apiKey, model: options.model }),
    hints: options.hints,
    timeoutMs: options.timeoutMs,
  });
}
