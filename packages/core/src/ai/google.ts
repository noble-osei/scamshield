import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateText, NoObjectGeneratedError, Output } from 'ai';
import { AiSchemaError, type GenerateFn } from './assessor';

export interface GoogleGenerateConfig {
  apiKey: string;
  /** Model id from the AI_MODEL env var. Never defaulted in code. */
  model: string;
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
      });
      return output;
    } catch (err) {
      if (NoObjectGeneratedError.isInstance(err)) throw new AiSchemaError();
      throw err;
    }
  };
}
