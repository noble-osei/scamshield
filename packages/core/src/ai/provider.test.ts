import { describe, expect, it } from 'vitest';
import { createAssessor, createGenerate } from './google';
import { createLanguageModel, providerOptionsFor, type AiModelConfig } from './provider';
import { createVisionGenerate, createVisionTranscriber } from './vision';

const google: AiModelConfig = { provider: 'google', apiKey: 'k', model: 'gemini-test' };
const claude: AiModelConfig = { provider: 'anthropic', apiKey: 'k', model: 'claude-test' };

describe('createLanguageModel', () => {
  it('builds both providers from explicit arguments', () => {
    const g = createLanguageModel(google) as { provider: string; modelId: string };
    const a = createLanguageModel(claude) as { provider: string; modelId: string };
    expect(g.modelId).toBe('gemini-test');
    expect(g.provider).toMatch(/google/);
    expect(a.modelId).toBe('claude-test');
    expect(a.provider).toMatch(/anthropic/);
  });

  it.each([
    ['a missing key', { ...claude, apiKey: ' ' }],
    ['a missing model', { ...claude, model: '' }],
    ['a missing key (google)', { ...google, apiKey: '' }],
    ['a missing model (google)', { ...google, model: ' ' }],
    ['an unknown provider', { ...claude, provider: 'openai' as 'google' }],
  ])('refuses %s', (_l, config) => {
    expect(() => createLanguageModel(config)).toThrow(TypeError);
    expect(() => createGenerate(config)).toThrow(TypeError);
    expect(() => createVisionGenerate(config)).toThrow(TypeError);
    expect(() => createAssessor({ primary: config })).toThrow(TypeError);
  });

  it('refuses a bad fallback too', () => {
    expect(() => createAssessor({ primary: google, fallback: { ...claude, apiKey: '' } })).toThrow(
      TypeError,
    );
    expect(() =>
      createVisionTranscriber({ primary: google, fallback: { ...claude, model: '' } }),
    ).toThrow(TypeError);
  });

  it('builds an assessor and a transcriber with a cross-provider fallback', () => {
    const a = createAssessor({ primary: claude, fallback: google });
    expect(typeof a.assessSafe).toBe('function');
    expect(typeof createVisionTranscriber({ primary: claude, fallback: google }).transcribe).toBe(
      'function',
    );
  });
});

describe('providerOptionsFor', () => {
  it('sends nothing for Google, and nothing for Claude set to the SDK default', () => {
    expect(providerOptionsFor(google)).toBeUndefined();
    expect(providerOptionsFor({ ...google, claudeThinking: 'disabled' })).toBeUndefined();
    expect(providerOptionsFor({ ...claude, claudeThinking: 'default' })).toBeUndefined();
  });

  it('maps the two Claude settings under test', () => {
    expect(providerOptionsFor({ ...claude, claudeThinking: 'low-effort' })).toEqual({
      anthropic: { effort: 'low' },
    });
    expect(providerOptionsFor({ ...claude, claudeThinking: 'disabled' })).toEqual({
      anthropic: { thinking: { type: 'disabled' }, effort: 'low' },
    });
  });
});

describe('providerOptionsFor on a model without effort (Haiku 4.5)', () => {
  const h45 = { ...claude, model: 'claude-haiku-4-5' };
  it('never sends effort', () => {
    expect(providerOptionsFor({ ...h45, claudeThinking: 'low-effort' })).toBeUndefined();
    expect(providerOptionsFor({ ...h45, claudeThinking: 'disabled' })).toEqual({
      anthropic: { thinking: { type: 'disabled' } },
    });
  });
  it('keeps Haiku 5.5 as before', () => {
    const h55 = { ...claude, model: 'claude-haiku-5-5' };
    expect(providerOptionsFor({ ...h55, claudeThinking: 'low-effort' })).toEqual({
      anthropic: { effort: 'low' },
    });
  });
});

describe('providerOptionsFor default', () => {
  it('is thinking off when unset, and the SDK default only when asked for', () => {
    expect(providerOptionsFor(claude)).toEqual({
      anthropic: { thinking: { type: 'disabled' }, effort: 'low' },
    });
    expect(providerOptionsFor({ ...claude, claudeThinking: 'default' })).toBeUndefined();
  });
});
