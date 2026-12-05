import { afterEach, describe, expect, it, vi } from 'vitest';
import * as route from './route';

afterEach(() => vi.unstubAllEnvs());

describe('regions route module', () => {
  it('exports GET only, so Next.js answers other methods with 405', () => {
    const methods = Object.keys(route).filter((k) => /^[A-Z]+$/.test(k) && k !== 'GET');
    expect(methods).toEqual([]);
    expect(typeof route.GET).toBe('function');
  });

  it('a missing ARCJET_KEY gives 503 through the real guard', async () => {
    vi.stubEnv('ARCJET_KEY', '');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const res = await route.GET(new Request('http://localhost/api/regions'));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('unavailable');
  });
});
