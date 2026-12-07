import { afterEach, describe, expect, it, vi } from 'vitest';
import * as route from './route';

afterEach(() => vi.unstubAllEnvs());

describe('route module (AC-3, AC-7, AC-10)', () => {
  it('AC-7: Node runtime, 20 s backstop, force dynamic', () => {
    expect(route.runtime).toBe('nodejs');
    expect(route.maxDuration).toBe(20);
    expect(route.dynamic).toBe('force-dynamic');
  });

  it('AC-3: exports POST only, so Next.js answers other methods with 405', () => {
    const methods = Object.keys(route).filter((k) => /^[A-Z]+$/.test(k) && k !== 'POST');
    expect(methods).toEqual([]);
    expect(typeof route.POST).toBe('function');
  });

  it('AC-10: a missing ARCJET_KEY gives 503 through the real guard, with no AI call', async () => {
    vi.stubEnv('ARCJET_KEY', '');
    const res = await route.POST(
      new Request('http://localhost/api/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'hello' }),
      }),
    );
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('unavailable');
  });
});
