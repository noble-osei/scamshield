import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { generateText, LanguageModel } from 'ai';

/** The AI SDK's own type for `providerOptions`. */
export type CallProviderOptions = NonNullable<
  Parameters<typeof generateText>[0]['providerOptions']
>;

export type AiProviderName = 'google' | 'anthropic';

/**
 * How hard a Claude model thinks. Haiku 5.5 thinks by default (effort `medium`); `low-effort` keeps
 * thinking but at effort `low`, `disabled` turns it off (allowed at `high` or below). `default`
 * sends neither. Ignored for Google.
 */
export type ClaudeThinking = 'default' | 'low-effort' | 'disabled';

export interface AiUsage {
  inputTokens?: number;
  outputTokens?: number;
  /** Wall-clock time of the SDK call. */
  ms: number;
}

/** Everything needed to build one model. Explicit arguments only: core never reads process.env. */
export interface AiModelConfig {
  provider: AiProviderName;
  apiKey: string;
  /** Model id from env (AI_MODEL / AI_FALLBACK_MODEL). Never defaulted in src. */
  model: string;
  /** SDK-level retries. Unset keeps the SDK default (2); the route and the eval want 0. */
  maxRetries?: number;
  /** Claude only. */
  claudeThinking?: ClaudeThinking;
  /** Image size limits Claude applies (vision only). Default: high-resolution (Claude 4.7 and later). */
  claudeImageTier?: 'high' | 'standard';
  /** Called after each successful SDK call with token counts and time. Carries no content. */
  onUsage?: (usage: AiUsage) => void;
}

export function assertModelConfig(config: AiModelConfig, who: string): void {
  if (config.provider !== 'google' && config.provider !== 'anthropic')
    throw new TypeError(`${who}: provider must be "google" or "anthropic"`);
  if (!config.apiKey.trim()) throw new TypeError(`${who}: apiKey is required`);
  if (!config.model.trim()) throw new TypeError(`${who}: model is required`);
}

/** The model both the assessor and the vision call use. */
export function createLanguageModel(config: AiModelConfig): LanguageModel {
  assertModelConfig(config, 'createLanguageModel');
  return config.provider === 'anthropic'
    ? createAnthropic({ apiKey: config.apiKey })(config.model)
    : createGoogleGenerativeAI({ apiKey: config.apiKey })(config.model);
}

/** Haiku 4.5 and earlier take no `effort`; sending it fails the request. */
const takesEffort = (model: string): boolean => !/^claude-haiku-[1-4](?!\d)/.test(model);

/**
 * `providerOptions` for one call: only Claude has any (effort / thinking). For a model without
 * `effort` (Haiku 4.5), `low-effort` sends nothing (thinking is already off there) and `disabled`
 * sends just `thinking: disabled`.
 */
export function providerOptionsFor(config: AiModelConfig): CallProviderOptions | undefined {
  if (config.provider !== 'anthropic') return undefined;
  const effort = takesEffort(config.model) ? { effort: 'low' } : {};
  // Unset means thinking off: chosen from the dev-split eval (spec _root/0002). 'default' is the explicit SDK default.
  switch (config.claudeThinking ?? 'disabled') {
    case 'low-effort':
      return Object.keys(effort).length > 0 ? { anthropic: effort } : undefined;
    case 'disabled':
      return { anthropic: { thinking: { type: 'disabled' }, ...effort } };
    default:
      return undefined;
  }
}
