import { AiAssessError, type AiAssessor, type AiRequest } from '@scamshield/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AI_TIMEOUT_MS, getAssessor, resetAssessorCache, trackAssessor } from './assessor';

const REQ = { text: 'hello', ruleHits: [] } as unknown as AiRequest;
const REVIEW = { hitReviews: [], extraFlags: [], claims: [], summary: 'ok' };

afterEach(() => {
  vi.restoreAllMocks();
  resetAssessorCache();
});

describe('getAssessor (AC-6, AC-7)', () => {
  it('is undefined when AI_PROVIDER is not google', () => {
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

describe('trackAssessor (AC-6, AC-8)', () => {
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
  it('passes maxRetries 0 and the 6 s timeout to core', async () => {
    vi.resetModules();
    const createGoogleGenerate = vi.fn(() => vi.fn());
    const createAiAssessor = vi.fn(() => ({ assess: vi.fn() }));
    vi.doMock('@scamshield/core', async (orig) => ({
      ...(await orig<typeof import('@scamshield/core')>()),
      createGoogleGenerate,
      createAiAssessor,
    }));
    const mod = await import('./assessor');
    mod.getAssessor({ AI_PROVIDER: 'google', AI_MODEL: 'm', GOOGLE_GENERATIVE_AI_API_KEY: 'k' });
    expect(createGoogleGenerate).toHaveBeenCalledWith({ apiKey: 'k', model: 'm', maxRetries: 0 });
    expect(createAiAssessor).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 6000 }));
    vi.doUnmock('@scamshield/core');
  });

  it('an image check gets a 4.5 s assessment cap, cached apart from the 6 s text assessor (AC-11)', async () => {
    vi.resetModules();
    const createAiAssessor = vi.fn(() => ({ assess: vi.fn() }));
    vi.doMock('@scamshield/core', async (orig) => ({
      ...(await orig<typeof import('@scamshield/core')>()),
      createGoogleGenerate: vi.fn(() => vi.fn()),
      createAiAssessor,
    }));
    vi.stubEnv('AI_PROVIDER', 'google');
    vi.stubEnv('AI_MODEL', 'm');
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'k');
    try {
      const mod = await import('./assessor');
      expect(mod.IMAGE_AI_TIMEOUT_MS).toBe(4500);
      const image = mod.getAssessor(undefined, mod.IMAGE_AI_TIMEOUT_MS);
      const text = mod.getAssessor();
      expect(image).not.toBe(text);
      expect(mod.getAssessor(undefined, mod.IMAGE_AI_TIMEOUT_MS)).toBe(image);
      expect(createAiAssessor).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 4500 }));
      expect(createAiAssessor).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 6000 }));
    } finally {
      vi.unstubAllEnvs();
      vi.doUnmock('@scamshield/core');
    }
  });
});
