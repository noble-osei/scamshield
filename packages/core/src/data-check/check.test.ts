import { describe, expect, it } from 'vitest';
import {
  attemptOnce,
  checkUrl,
  confirmHostMissing,
  runPool,
  USER_AGENT,
  type CheckDeps,
  type FetchLike,
  type FetchResponse,
} from './check';

type Step = number | { status: number; location: string } | Error;

/** A fake fetch that replays `steps` in order and records every call. */
function fakeNetwork(steps: Step[]) {
  const calls: { url: string; method: string; ua: string | undefined }[] = [];
  const cancelled: boolean[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, method: init.method, ua: init.headers['User-Agent'] });
    const step = steps[Math.min(calls.length - 1, steps.length - 1)]!;
    if (step instanceof Error) throw step;
    const status = typeof step === 'number' ? step : step.status;
    const location = typeof step === 'number' ? null : step.location;
    const index = cancelled.push(false) - 1;
    const res: FetchResponse = {
      status,
      headers: { get: (n) => (n.toLowerCase() === 'location' ? location : null) },
      body: {
        cancel: () => {
          cancelled[index] = true;
        },
      },
    };
    return res;
  };
  return { fetch, calls, cancelled };
}

const noDns = async () => {
  throw Object.assign(new Error('x'), { code: 'ESERVFAIL' });
};
const deps = (fetch: FetchLike, over: Partial<CheckDeps> = {}) => {
  const sleeps: number[] = [];
  const d: CheckDeps = {
    fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    resolve: noDns,
    ...over,
  };
  return { d, sleeps };
};
const err = (name: string, code?: string) =>
  Object.assign(new Error(name), { name, ...(code ? { cause: { code } } : {}) });

describe('attemptOnce', () => {
  it('HEAD 405 then GET 200 is ok, and every body is cancelled, never read', async () => {
    const net = fakeNetwork([405, 200]);
    const { d } = deps(net.fetch);
    expect(await attemptOnce('https://a.example/', d)).toEqual({ status: 'ok', detail: '200' });
    expect(net.calls.map((c) => c.method)).toEqual(['HEAD', 'GET']);
    expect(net.cancelled).toEqual([true, true]);
    expect(net.calls.every((c) => c.ua === USER_AGENT)).toBe(true);
  });

  it.each([403, 501])('falls back to GET on HEAD %i', async (code) => {
    const net = fakeNetwork([code, 204]);
    expect((await attemptOnce('https://a.example/', deps(net.fetch).d)).status).toBe('ok');
    expect(net.calls.map((c) => c.method)).toEqual(['HEAD', 'GET']);
  });

  it('follows a redirect chain to 2xx (relative Location included)', async () => {
    const net = fakeNetwork([
      { status: 301, location: '/moved' },
      { status: 302, location: 'https://b.example/final' },
      200,
    ]);
    expect(await attemptOnce('https://a.example/start', deps(net.fetch).d)).toEqual({
      status: 'ok',
      detail: '200',
    });
    expect(net.calls.map((c) => c.url)).toEqual([
      'https://a.example/start',
      'https://a.example/moved',
      'https://b.example/final',
    ]);
  });

  it('5 redirects then 200 is ok; 6 redirects is dead', async () => {
    const hop = { status: 302, location: '/next' };
    expect(
      (
        await attemptOnce(
          'https://a.example/',
          deps(fakeNetwork([hop, hop, hop, hop, hop, 200]).fetch).d,
        )
      ).status,
    ).toBe('ok');
    expect(
      await attemptOnce(
        'https://a.example/',
        deps(fakeNetwork([hop, hop, hop, hop, hop, hop, 200]).fetch).d,
      ),
    ).toEqual({ status: 'dead', detail: 'too-many-redirects' });
  });

  it('404 and 410 are dead, also at the end of a chain', async () => {
    expect((await attemptOnce('https://a.example/', deps(fakeNetwork([404]).fetch).d)).status).toBe(
      'dead',
    );
    expect((await attemptOnce('https://a.example/', deps(fakeNetwork([410]).fetch).d)).status).toBe(
      'dead',
    );
    expect(
      (
        await attemptOnce(
          'https://a.example/',
          deps(fakeNetwork([{ status: 301, location: '/x' }, 404]).fetch).d,
        )
      ).status,
    ).toBe('dead');
  });

  it.each([401, 403, 429, 500, 503, 400, 418])(
    'status %i is unreachable, not dead',
    async (code) => {
      const net = fakeNetwork([code]);
      expect((await attemptOnce('https://a.example/', deps(net.fetch).d)).status).toBe(
        'unreachable',
      );
    },
  );

  it('a redirect with no Location, or an unparsable one, is unreachable', async () => {
    expect((await attemptOnce('https://a.example/', deps(fakeNetwork([302]).fetch).d)).status).toBe(
      'unreachable',
    );
    expect(
      (
        await attemptOnce(
          'https://a.example/',
          deps(fakeNetwork([{ status: 302, location: 'http://[' }]).fetch).d,
        )
      ).detail,
    ).toBe('bad-redirect');
  });

  it('a timeout or reset is unreachable with its code', async () => {
    expect(
      await attemptOnce('https://a.example/', deps(fakeNetwork([err('TimeoutError')]).fetch).d),
    ).toEqual({
      status: 'unreachable',
      detail: 'TimeoutError',
    });
    expect(
      (
        await attemptOnce(
          'https://a.example/',
          deps(fakeNetwork([err('TypeError', 'ECONNRESET')]).fetch).d,
        )
      ).detail,
    ).toBe('ECONNRESET');
  });

  it('ENOTFOUND is dead only when DNS says NXDOMAIN and the control host resolves', async () => {
    const lookup = err('TypeError', 'ENOTFOUND');
    const nx = Object.assign(new Error('nx'), { code: 'ENOTFOUND' });
    const resolve = async (host: string) => {
      if (host === 'example.com') return [];
      throw nx;
    };
    expect(
      await attemptOnce('https://gone.example/', deps(fakeNetwork([lookup]).fetch, { resolve }).d),
    ).toEqual({ status: 'dead', detail: 'ENOTFOUND' });
  });

  it('ENOTFOUND while the control host also fails is unreachable (we are offline)', async () => {
    const nx = Object.assign(new Error('nx'), { code: 'ENOTFOUND' });
    const resolve = async () => {
      throw nx;
    };
    expect(
      (
        await attemptOnce(
          'https://gone.example/',
          deps(fakeNetwork([err('TypeError', 'ENOTFOUND')]).fetch, { resolve }).d,
        )
      ).status,
    ).toBe('unreachable');
  });

  it('ENOTFOUND where DNS has the host (or says ENODATA) is unreachable', async () => {
    expect(await confirmHostMissing('a.example', async () => [])).toBe(false);
    expect(
      await confirmHostMissing('a.example', async () => {
        throw Object.assign(new Error('d'), { code: 'ENODATA' });
      }),
    ).toBe(false);
  });
});

describe('checkUrl: flakiness guard', () => {
  it('404 three times is dead, retried after 5 s then 15 s', async () => {
    const net = fakeNetwork([404, 404, 404]);
    const { d, sleeps } = deps(net.fetch);
    expect(await checkUrl('https://a.example/', d)).toEqual({ status: 'dead', detail: '404' });
    expect(sleeps).toEqual([5_000, 15_000]);
    expect(net.calls).toHaveLength(3);
  });

  it('404 then 200 is ok, and it stops retrying', async () => {
    const net = fakeNetwork([404, 200, 404]);
    const { d, sleeps } = deps(net.fetch);
    expect((await checkUrl('https://a.example/', d)).status).toBe('ok');
    expect(sleeps).toEqual([5_000]);
    expect(net.calls).toHaveLength(2);
  });

  it('an ok first try does not sleep or retry', async () => {
    const net = fakeNetwork([200]);
    const { d, sleeps } = deps(net.fetch);
    await checkUrl('https://a.example/', d);
    expect(sleeps).toEqual([]);
    expect(net.calls).toHaveLength(1);
  });

  it('a timeout three times is unreachable', async () => {
    const { d } = deps(fakeNetwork([err('TimeoutError')]).fetch);
    expect(await checkUrl('https://a.example/', d)).toEqual({
      status: 'unreachable',
      detail: 'TimeoutError',
    });
  });

  it('dead then unreachable then dead is unreachable (not every attempt said dead)', async () => {
    const { d } = deps(fakeNetwork([404, 503, 404]).fetch);
    expect((await checkUrl('https://a.example/', d)).status).toBe('unreachable');
  });
});

describe('runPool', () => {
  it('runs at most 4 at once overall and 1 at a time per host, in input order', async () => {
    const items = ['a1', 'a2', 'a3', 'b1', 'c1', 'd1', 'e1', 'f1'].map((n) => ({ n, host: n[0]! }));
    let active = 0;
    let peak = 0;
    const perHost = new Map<string, number>();
    let hostPeak = 0;
    const out = await runPool(
      items,
      (i) => i.host,
      4,
      async (i) => {
        active += 1;
        peak = Math.max(peak, active);
        const h = (perHost.get(i.host) ?? 0) + 1;
        perHost.set(i.host, h);
        hostPeak = Math.max(hostPeak, h);
        await new Promise((r) => setTimeout(r, 5));
        active -= 1;
        perHost.set(i.host, h - 1);
        return i.n;
      },
    );
    expect(out).toEqual(items.map((i) => i.n));
    expect(peak).toBeLessThanOrEqual(4);
    expect(peak).toBeGreaterThan(1);
    expect(hostPeak).toBe(1);
  });

  it('resolves an empty list', async () => {
    expect(
      await runPool(
        [],
        () => 'h',
        4,
        async () => 1,
      ),
    ).toEqual([]);
  });
});

describe('blocked redirects', () => {
  const blocked = [
    'ftp://x.example/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'http://localhost/',
    'http://LOCALHOST:8080/x',
    'http://app.localhost/',
    'http://127.0.0.1/',
    'http://127.1/',
    'http://2130706433/',
    'http://0x7f.0.0.1/',
    'http://0.0.0.0/',
    'http://10.1.2.3/',
    'http://100.64.0.1/',
    'http://172.16.0.1/',
    'http://172.31.255.255/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/',
    'http://[::]/',
    'http://[fc00::1]/',
    'http://[fd12:3456::1]/',
    'http://[fe80::1]/',
    'http://[febf::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:10.0.0.1]/',
    'http://[::ffff:169.254.169.254]/',
  ];

  it.each(blocked)('refuses a redirect to %s without connecting to it', async (target) => {
    const net = fakeNetwork([{ status: 302, location: target }, 200]);
    const out = await attemptOnce('https://a.example/', deps(net.fetch).d);
    expect(out).toEqual({ status: 'unreachable', detail: 'blocked-redirect' });
    expect(net.calls.map((c) => c.url)).toEqual(['https://a.example/']);
  });

  it('refuses at any hop of a chain, and never marks it dead', async () => {
    const net = fakeNetwork([
      { status: 301, location: 'https://b.example/' },
      { status: 301, location: 'http://10.0.0.5/admin' },
      404,
    ]);
    const out = await checkUrl('https://a.example/', deps(net.fetch).d);
    expect(out).toEqual({ status: 'unreachable', detail: 'blocked-redirect' });
    expect(net.calls.some((c) => c.url.includes('10.0.0.5'))).toBe(false);
  });

  it.each([
    'https://gov.example/page',
    'http://8.8.8.8/',
    'http://172.15.0.1/',
    'http://172.32.0.1/',
    'http://100.63.0.1/',
    'http://100.128.0.1/',
    'http://193.168.1.1/',
    'http://[2001:db8::1]/',
    'http://[2606:4700::1111]/',
    'http://[fec0::1]/',
    'http://notlocalhost.example/',
    'http://localhost.example.com/',
  ])('follows a redirect to the public target %s', async (target) => {
    const net = fakeNetwork([{ status: 302, location: target }, 200]);
    const out = await attemptOnce('https://a.example/', deps(net.fetch).d);
    expect(out.status).toBe('ok');
    expect(net.calls).toHaveLength(2);
  });
});
