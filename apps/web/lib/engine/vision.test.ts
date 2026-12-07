import { beforeEach, describe, expect, it, vi } from 'vitest';

const createGoogleTranscriber = vi.fn<(options: unknown) => { transcribe: () => void }>(() => ({
  transcribe: vi.fn(),
}));

vi.mock('@scamshield/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@scamshield/core')>()),
  createGoogleTranscriber: (options: unknown) => createGoogleTranscriber(options),
}));

import { getTranscriber, resetTranscriberCache, TRANSCRIBE_TIMEOUT_MS } from './vision';

const env = {
  AI_PROVIDER: 'google',
  GOOGLE_GENERATIVE_AI_API_KEY: ' key-123 ',
  AI_MODEL: 'some-model',
};

beforeEach(() => {
  createGoogleTranscriber.mockClear();
  resetTranscriberCache();
});

describe('getTranscriber', () => {
  it('uses the assessor key and model, one provider call, and the 4 s cap (AC-11)', () => {
    expect(getTranscriber(env)).toBeDefined();
    expect(TRANSCRIBE_TIMEOUT_MS).toBe(4000);
    expect(createGoogleTranscriber).toHaveBeenCalledWith({
      apiKey: 'key-123',
      model: 'some-model',
      maxRetries: 0,
      timeoutMs: 4000,
      retry: { totalBudgetMs: 6000, delayMs: 400, minMs: 2000 },
    });
  });

  it('passes AI_FALLBACK_MODEL as fallbackModel when set, and leaves it out when blank', () => {
    getTranscriber({ ...env, AI_FALLBACK_MODEL: ' other-flash ' });
    expect(createGoogleTranscriber).toHaveBeenLastCalledWith(
      expect.objectContaining({ fallbackModel: 'other-flash', model: 'some-model' }),
    );
    getTranscriber({ ...env, AI_FALLBACK_MODEL: '  ' });
    expect(createGoogleTranscriber.mock.calls.at(-1)![0]).not.toHaveProperty('fallbackModel');
  });

  it.each([
    ['no provider', { ...env, AI_PROVIDER: undefined }],
    ['no key', { ...env, GOOGLE_GENERATIVE_AI_API_KEY: ' ' }],
    ['no model', { ...env, AI_MODEL: undefined }],
  ])('is undefined with %s, so an image cannot be read', (_label, e) => {
    expect(getTranscriber(e)).toBeUndefined();
    expect(createGoogleTranscriber).not.toHaveBeenCalled();
  });

  it('builds one transcriber per server instance when reading process.env', () => {
    vi.stubEnv('AI_PROVIDER', 'google');
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'k');
    vi.stubEnv('AI_MODEL', 'm');
    try {
      expect(getTranscriber()).toBe(getTranscriber());
      expect(createGoogleTranscriber).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
