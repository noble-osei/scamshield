import { beforeEach, describe, expect, it, vi } from 'vitest';

const createVisionTranscriber = vi.fn<(options: unknown) => { transcribe: () => void }>(() => ({
  transcribe: vi.fn(),
}));

vi.mock('@scamshield/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@scamshield/core')>()),
  createVisionTranscriber: (options: unknown) => createVisionTranscriber(options),
}));

import { getTranscriber, resetTranscriberCache, TRANSCRIBE_TIMEOUT_MS } from './vision';

const google = {
  AI_PROVIDER: 'google',
  GOOGLE_GENERATIVE_AI_API_KEY: ' key-123 ',
  AI_MODEL: 'some-model',
};
const claude = {
  AI_PROVIDER: 'anthropic',
  AI_MODEL: 'claude-haiku-5-5',
  ANTHROPIC_API_KEY: 'ant-key',
  AI_FALLBACK_PROVIDER: 'google',
  AI_FALLBACK_MODEL: 'flash-lite',
  GOOGLE_GENERATIVE_AI_API_KEY: 'g-key',
};
const RETRY = { totalBudgetMs: 6000, delayMs: 400, minMs: 2000 };

beforeEach(() => {
  createVisionTranscriber.mockClear();
  resetTranscriberCache();
});

describe('getTranscriber', () => {
  it('google only: one model, no SDK retries, the 4 s cap and the one retry (AC-11)', () => {
    expect(getTranscriber(google)).toBeDefined();
    expect(TRANSCRIBE_TIMEOUT_MS).toBe(4000);
    expect(createVisionTranscriber).toHaveBeenCalledWith({
      primary: { provider: 'google', apiKey: 'key-123', model: 'some-model', maxRetries: 0 },
      timeoutMs: 4000,
      retry: RETRY,
    });
  });

  it('unset AI_FALLBACK_PROVIDER: the fallback model is on the same provider (T11)', () => {
    getTranscriber({ ...google, AI_FALLBACK_MODEL: ' other-flash ' });
    expect(createVisionTranscriber).toHaveBeenLastCalledWith(
      expect.objectContaining({
        primary: expect.objectContaining({ provider: 'google', model: 'some-model' }),
        fallback: expect.objectContaining({ provider: 'google', model: 'other-flash' }),
      }),
    );
    getTranscriber({ ...google, AI_FALLBACK_MODEL: '  ' });
    expect(createVisionTranscriber.mock.calls.at(-1)![0]).not.toHaveProperty('fallback');
  });

  it('anthropic main + google fallback with both keys: both are injected', () => {
    getTranscriber(claude);
    expect(createVisionTranscriber).toHaveBeenCalledWith({
      primary: {
        provider: 'anthropic',
        apiKey: 'ant-key',
        model: 'claude-haiku-5-5',
        maxRetries: 0,
      },
      fallback: { provider: 'google', apiKey: 'g-key', model: 'flash-lite', maxRetries: 0 },
      timeoutMs: 4000,
      retry: RETRY,
    });
  });

  it('missing ANTHROPIC_API_KEY: the Google fallback answers alone', () => {
    getTranscriber({ ...claude, ANTHROPIC_API_KEY: ' ' });
    const options = createVisionTranscriber.mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(options.primary).toMatchObject({ provider: 'google', model: 'flash-lite' });
    expect(options).not.toHaveProperty('fallback');
  });

  it('missing fallback key: the main one answers alone', () => {
    getTranscriber({ ...claude, GOOGLE_GENERATIVE_AI_API_KEY: undefined });
    const options = createVisionTranscriber.mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(options.primary).toMatchObject({ provider: 'anthropic' });
    expect(options).not.toHaveProperty('fallback');
  });

  it.each([
    ['no provider', { ...google, AI_PROVIDER: undefined }],
    ['an unknown provider', { ...google, AI_PROVIDER: 'openai' }],
    ['no key', { ...google, GOOGLE_GENERATIVE_AI_API_KEY: ' ' }],
    ['no model', { ...google, AI_MODEL: undefined }],
    ['anthropic with only the Google key', { ...google, AI_PROVIDER: 'anthropic' }],
    ['an empty env', {}],
  ])('is undefined with %s', (_label, env) => {
    expect(getTranscriber(env)).toBeUndefined();
    expect(createVisionTranscriber).not.toHaveBeenCalled();
  });

  it('caches the transcriber for the process env', () => {
    vi.stubEnv('AI_PROVIDER', 'google');
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'k');
    vi.stubEnv('AI_MODEL', 'm');
    const first = getTranscriber();
    expect(getTranscriber()).toBe(first);
    expect(createVisionTranscriber).toHaveBeenCalledTimes(1);
    vi.unstubAllEnvs();
  });
});
