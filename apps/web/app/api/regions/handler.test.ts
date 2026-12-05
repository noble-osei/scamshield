import { describe, expect, it, vi } from 'vitest';
import type { RegionPack } from '@scamshield/core';
import type { Guard, GuardOutcome } from '../analyze/guard';
import { createRegionsHandler } from './handler';

const regions = new Map([['gh', { code: 'gh', name: 'Ghana' } as RegionPack]]);
const req = new Request('http://localhost/api/regions');

function run(outcome: GuardOutcome) {
  const log = vi.fn();
  const guard: Guard = async () => outcome;
  return createRegionsHandler({ guard, regions, log })(req).then((res) => ({ res, log }));
}

describe('GET /api/regions handler', () => {
  it('returns global plus each pack with code and name only, and is cacheable', async () => {
    const { res } = await run({ kind: 'allow' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(await res.json()).toEqual({
      regions: [
        { code: 'global', name: 'Global' },
        { code: 'gh', name: 'Ghana' },
      ],
    });
  });

  it('fails open on a transient Arcjet error', async () => {
    const { res } = await run({ kind: 'error' });
    expect(res.status).toBe(200);
    // No allow verdict, so a shared cache must not keep it for an hour.
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('rate limit deny: 429 with Retry-After, standard error shape, not cached', async () => {
    const { res } = await run({
      kind: 'deny',
      cause: 'rate',
      window: 'minute',
      retryAfterSeconds: 12,
    });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('12');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await res.json()).error.code).toBe('rate_limited');
  });

  it('shield deny: 403 forbidden', async () => {
    const { res } = await run({ kind: 'deny', cause: 'shield' });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('forbidden');
  });

  it.each(['key_rejected', 'config', 'unconfigured'] as const)(
    '%s fails closed with 503',
    async (kind) => {
      const { res } = await run({ kind });
      expect(res.status).toBe(503);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect((await res.json()).error.code).toBe('unavailable');
    },
  );

  it('logs metadata only', async () => {
    const { log } = await run({ kind: 'allow' });
    expect(log).toHaveBeenCalledWith({ route: 'regions', status: 200, arcjet: 'allow' });
  });
});
