import { describe, expect, it } from 'vitest';
import { makeCore, makeRegion } from '../test-fixtures';
import { CoreCatalogSchema, RegionPackSchema } from '../schemas/catalog';
import { buildLlmHints, createAiAssessorFromEnv } from './env';

describe('createAiAssessorFromEnv', () => {
  const full = {
    AI_PROVIDER: 'google',
    AI_MODEL: 'some-model-id',
    GOOGLE_GENERATIVE_AI_API_KEY: 'key',
  };

  it('creates an assessor when provider, model and key are set', () => {
    expect(createAiAssessorFromEnv(full)).toBeDefined();
  });

  it.each([
    ['no provider', { ...full, AI_PROVIDER: undefined }],
    ['unsupported provider', { ...full, AI_PROVIDER: 'openai' }],
    ['no model (never defaulted)', { ...full, AI_MODEL: undefined }],
    ['blank model', { ...full, AI_MODEL: '  ' }],
    ['no key', { ...full, GOOGLE_GENERATIVE_AI_API_KEY: undefined }],
    ['empty env', {}],
  ])('returns undefined (degraded mode) for %s', (_name, env) => {
    expect(createAiAssessorFromEnv(env)).toBeUndefined();
  });
});

describe('buildLlmHints', () => {
  it('collects non-empty llmHints from core and region indicators', () => {
    const core = CoreCatalogSchema.parse({
      ...makeCore(),
      indicators: makeCore().indicators.map((i) => ({ ...i, llmHint: 'A hint.' })),
    });
    const r = makeRegion();
    const region = RegionPackSchema.parse({
      ...r,
      indicators: r.indicators.map((i) => ({ ...i, llmHint: 'Region hint.' })),
    });
    const hints = buildLlmHints(core, region);
    expect(hints['credential-request']).toBe('A hint.');
    expect(hints['gh-momo-pin-request']).toBe('Region hint.');
  });

  it('skips indicators with an empty hint', () => {
    const core = CoreCatalogSchema.parse(makeCore());
    expect(buildLlmHints(core)).toEqual({});
  });
});
