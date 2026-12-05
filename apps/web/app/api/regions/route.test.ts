import { afterEach, describe, expect, it, vi } from 'vitest';
import * as route from './route';

afterEach(() => vi.unstubAllEnvs());

describe('regions route module', () => {
  it('exports no write methods, so Next.js answers POST, PUT, PATCH and DELETE with 405', () => {
    const methods = Object.keys(route).filter((k) => /^[A-Z]+$/.test(k));
    expect(methods.sort()).toEqual(['GET', 'HEAD', 'OPTIONS']);
  });

  it.each(['HEAD', 'OPTIONS'] as const)(
    '%s answers 405 with Allow: GET, not the Next default',
    async (m) => {
      const res = route[m]();
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('GET');
      expect((await res.json()).error.code).toBe('method_not_allowed');
    },
  );

  it('a missing ARCJET_KEY gives 503 through the real guard', async () => {
    vi.stubEnv('ARCJET_KEY', '');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const res = await route.GET(new Request('http://localhost/api/regions'));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('unavailable');
  });
});
