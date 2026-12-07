import { AiAssessError, type AiAssessor, type AiRequest } from '@scamshield/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

const createAssessor = vi.fn<(options: unknown) => AiAssessor>(() => ({ assess: vi.fn() }));

vi.mock('@scamshield/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@scamshield/core')>()),
  createAssessor: (options: unknown) => createAssessor(options),
}));

import {
  AI_TIMEOUT_MS,
  getAssessor,
  IMAGE_AI_TIMEOUT_MS,
  resetAssessorCache,
  resolveAiConfig,
  trackAssessor,
} from './assessor';

const REQ = { text: 'hello', ruleHits: [] } as unknown as AiRequest;
const REVIEW = { hitReviews: [], extraFlags: [], claims: [], summary: 'ok' };

afterEach(() => {
  vi.restoreAllMocks();
  createAssessor.mockClear();
  resetAssessorCache();
});

describe('getAssessor (AC-6, AC-7)', () => {
  it('is undefined when AI_PROVIDER is not a known provider', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(
      getAssessor({ AI_PROVIDER: 'other', AI_MODEL: 'm', GOOGLE_GENERATIVE_AI_API_KEY: 'k' }),
    ).toBeUndefined();
  });

  it.each([
    ['no model', { AI_PROVIDER: 'google', GOOGLE_GENERATIVE_AI_API_KEY: 'k' }],
    ['no key', { AI_PROVIDER: 'google', AI_MODEL: 'm' }],
    ['blank key', { AI_PROVIDER: 'google', AI_MODEL: 'm', GOOGLE_GENERATIVE_AI_API_KEY: '  ' }],
    ['empty env', {}],
  ])('is undefined with %s', (_label, env) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(getAssessor(env)).toBeUndefined();
  });

  it('warns once per cold start, without content', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    getAssessor({});
    getAssessor({});
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('builds an assessor when provider, model and key are set', () => {
    const a = getAssessor({
      AI_PROVIDER: 'google',
      AI_MODEL: 'm',
      GOOGLE_GENERATIVE_AI_API_KEY: 'k',
    });
    expect(typeof a?.assess).toBe('function');
  });

  it('caps the AI at 6 seconds', () => {
    expect(AI_TIMEOUT_MS).toBe(6000);
  });
});

describe('resolveAiConfig: the env matrix', () => {
  const both = {
    AI_PROVIDER: 'anthropic',
    AI_MODEL: 'claude-haiku-5-5',
    ANTHROPIC_API_KEY: 'ant',
    AI_FALLBACK_PROVIDER: 'google',
    AI_FALLBACK_MODEL: 'flash-lite',
    GOOGLE_GENERATIVE_AI_API_KEY: 'goog',
  };
  const ant = { provider: 'anthropic', model: 'claude-haiku-5-5', apiKey: 'ant', maxRetries: 0 };
  const goog = { provider: 'google', model: 'flash-lite', apiKey: 'goog', maxRetries: 0 };

  it('anthropic main + google fallback with both keys: both are injected', () => {
    expect(resolveAiConfig(both)).toEqual({ primary: ant, fallback: goog });
    getAssessor(both);
    expect(createAssessor).toHaveBeenCalledWith(
      expect.objectContaining({ primary: ant, fallback: goog, timeoutMs: AI_TIMEOUT_MS }),
    );
  });

  it('missing ANTHROPIC_API_KEY: the Google fallback answers alone', () => {
    expect(resolveAiConfig({ ...both, ANTHROPIC_API_KEY: undefined })).toEqual({ primary: goog });
  });

  it('missing fallback key or model: the main one answers alone', () => {
    expect(resolveAiConfig({ ...both, GOOGLE_GENERATIVE_AI_API_KEY: '' })).toEqual({
      primary: ant,
    });
    expect(resolveAiConfig({ ...both, AI_FALLBACK_MODEL: undefined })).toEqual({ primary: ant });
  });

  it('unset AI_FALLBACK_PROVIDER: the fallback model is on the main provider (T11)', () => {
    const env = {
      AI_PROVIDER: 'google',
      AI_MODEL: 'flash-lite',
      GOOGLE_GENERATIVE_AI_API_KEY: 'goog',
      AI_FALLBACK_MODEL: 'flash',
    };
    expect(resolveAiConfig(env)).toEqual({
      primary: goog,
      fallback: { ...goog, model: 'flash' },
    });
    expect(resolveAiConfig({ ...env, AI_FALLBACK_MODEL: undefined })).toEqual({ primary: goog });
  });

  it('google only: unchanged from today', () => {
    const env = {
      AI_PROVIDER: 'google',
      AI_MODEL: 'flash-lite',
      GOOGLE_GENERATIVE_AI_API_KEY: 'goog',
    };
    expect(resolveAiConfig(env)).toEqual({ primary: goog });
  });

  it('ignores an unknown fallback provider, and never reads the wrong provider key', () => {
    expect(resolveAiConfig({ ...both, AI_FALLBACK_PROVIDER: 'openai' })).toEqual({ primary: ant });
    expect(
      resolveAiConfig({
        AI_PROVIDER: 'anthropic',
        AI_MODEL: 'm',
        GOOGLE_GENERATIVE_AI_API_KEY: 'g',
      }),
    ).toBeUndefined();
  });
});

describe('trackAssessor (AC-6, AC-8)', () => {
  it('forwards the observer to the wrapped assessor, so attempts reach the route', async () => {
    const attempts: unknown[] = [];
    const base: AiAssessor = {
      assess: vi.fn(async (_req, observer) => {
        observer?.onAttempt?.({ attempt: 1, ok: true, provider: 'anthropic' });
        return REVIEW;
      }),
    };
    await trackAssessor(base).ai?.assess(REQ, { onAttempt: (a) => attempts.push(a) });
    expect(attempts).toEqual([{ attempt: 1, ok: true, provider: 'anthropic' }]);
  });

  it('reports off when no assessor is configured', () => {
    expect(trackAssessor(undefined).outcome()).toBe('off');
  });

  it('reports none when the AI answers', async () => {
    const base: AiAssessor = { assess: vi.fn().mockResolvedValue(REVIEW) };
    const t = trackAssessor(base);
    await expect(t.ai?.assess(REQ)).resolves.toEqual(REVIEW);
    expect(t.outcome()).toBe('none');
  });

  it('records the provider status, and has none when the AI answers', async () => {
    const err = new AiAssessError({ code: 'provider', message: 'x', status: 503 });
    const failing = trackAssessor({ assess: vi.fn().mockRejectedValue(err) });
    await expect(failing.ai?.assess(REQ)).rejects.toBe(err);
    expect(failing.status()).toBe(503);
    const ok = trackAssessor({ assess: vi.fn().mockResolvedValue(REVIEW) });
    await ok.ai?.assess(REQ);
    expect(ok.status()).toBeUndefined();
  });

  it.each(['timeout', 'schema', 'provider'] as const)('records %s and rethrows', async (code) => {
    const err = new AiAssessError({ code, message: 'x' });
    const t = trackAssessor({ assess: vi.fn().mockRejectedValue(err) });
    await expect(t.ai?.assess(REQ)).rejects.toBe(err);
    expect(t.outcome()).toBe(code);
  });

  it('records a non core error as provider', async () => {
    const t = trackAssessor({ assess: vi.fn().mockRejectedValue(new Error('boom')) });
    await expect(t.ai?.assess(REQ)).rejects.toThrow('boom');
    expect(t.outcome()).toBe('provider');
  });
});

describe('getAssessor wiring (AC-6, AC-7)', () => {
  const google = { AI_PROVIDER: 'google', AI_MODEL: 'm', GOOGLE_GENERATIVE_AI_API_KEY: 'k' };

  it('passes maxRetries 0 and the 6 s timeout to core', () => {
    getAssessor(google);
    expect(createAssessor).toHaveBeenCalledWith(
      expect.objectContaining({
        primary: { provider: 'google', model: 'm', apiKey: 'k', maxRetries: 0 },
        timeoutMs: 6000,
      }),
    );
  });

  it('an image check gets a 4.5 s assessment cap, cached apart from the 6 s text assessor (AC-11)', () => {
    vi.stubEnv('AI_PROVIDER', 'google');
    vi.stubEnv('AI_MODEL', 'm');
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'k');
    try {
      expect(IMAGE_AI_TIMEOUT_MS).toBe(4500);
      const image = getAssessor(undefined, IMAGE_AI_TIMEOUT_MS);
      const text = getAssessor();
      expect(image).not.toBe(text);
      expect(getAssessor(undefined, IMAGE_AI_TIMEOUT_MS)).toBe(image);
      expect(createAssessor).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 4500 }));
      expect(createAssessor).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 6000 }));
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
