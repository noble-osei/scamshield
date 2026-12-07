import { beforeEach, describe, expect, it, vi } from 'vitest';

const createVisionTranscriber = vi.fn<(options: unknown) => { transcribe: () => void }>(() => ({
  transcribe: vi.fn(),
}));

vi.mock('@scamshield/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@scamshield/core')>()),
  createVisionTranscriber: (options: unknown) => createVisionTranscriber(options),
}));

import { createTranscriber, type VisionGenerateFn } from '@scamshield/core';
import {
  getTranscriber,
  resetTranscriberCache,
  TRANSCRIBE_RETRY,
  TRANSCRIBE_TIMEOUT_MS,
} from './vision';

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
const RETRY = { totalBudgetMs: 8500, delayMs: 400, minMs: 2000 };

beforeEach(() => {
  createVisionTranscriber.mockClear();
  resetTranscriberCache();
});

describe('getTranscriber', () => {
  it('google only: one model, no SDK retries, the 6 s cap and the 8.5 s budget (AC-11)', () => {
    expect(getTranscriber(google)).toBeDefined();
    expect(TRANSCRIBE_TIMEOUT_MS).toBe(6000);
    expect(TRANSCRIBE_RETRY).toEqual(RETRY);
    expect(createVisionTranscriber).toHaveBeenCalledWith({
      primary: { provider: 'google', apiKey: 'key-123', model: 'some-model', maxRetries: 0 },
      timeoutMs: 6000,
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
      timeoutMs: 6000,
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

describe('a first attempt that times out at 6 s (AC-11)', () => {
  const image = { mimeType: 'image/png', data: new Uint8Array([1]) };
  const OK = { readable: true, segments: [{ text: 'hi', box_2d: [0, 0, 1000, 1000] }] };

  function setup(withFallback: boolean) {
    const generate = vi.fn<VisionGenerateFn>(() => new Promise(() => {}));
    const retryGenerate = vi.fn<VisionGenerateFn>(async () => OK);
    const transcriber = createTranscriber({
      generate,
      timeoutMs: TRANSCRIBE_TIMEOUT_MS,
      retry: TRANSCRIBE_RETRY,
      ...(withFallback ? { retryGenerate, provider: 'anthropic', retryProvider: 'google' } : {}),
    });
    return { generate, retryGenerate, transcriber };
  }

  it('makes exactly one fallback call when a fallback is configured', async () => {
    vi.useFakeTimers();
    try {
      const { generate, retryGenerate, transcriber } = setup(true);
      const attempts: unknown[] = [];
      const done = transcriber.transcribe(image, { onAttempt: (a) => attempts.push(a) });
      await vi.advanceTimersByTimeAsync(TRANSCRIBE_TIMEOUT_MS + TRANSCRIBE_RETRY.delayMs + 1);
      await expect(done).resolves.toMatchObject({ readable: true });
      expect(generate).toHaveBeenCalledTimes(1);
      expect(retryGenerate).toHaveBeenCalledTimes(1);
      expect(attempts).toEqual([
        { attempt: 1, ok: false, provider: 'anthropic' },
        { attempt: 2, ok: true, provider: 'google' },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('makes no second call without a fallback', async () => {
    vi.useFakeTimers();
    try {
      const { generate, transcriber } = setup(false);
      const done = transcriber.transcribe(image);
      const rejected = expect(done).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(TRANSCRIBE_TIMEOUT_MS + 10_000);
      await rejected;
      expect(generate).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
