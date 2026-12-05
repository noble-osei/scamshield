import { beforeEach, describe, expect, it, vi } from 'vitest';

const protect = vi.fn();
const arcjetFactory = vi.fn<(opts: unknown) => { protect: typeof protect }>(() => ({ protect }));
const shield = vi.fn((o: unknown) => ({ rule: 'shield', o }));
const detectBot = vi.fn((o: unknown) => ({ rule: 'bot', o }));
const slidingWindow = vi.fn((o: unknown) => ({ rule: 'window', o }));

vi.mock('@arcjet/next', () => ({
  default: (opts: unknown) => arcjetFactory(opts),
  shield: (o: unknown) => shield(o),
  detectBot: (o: unknown) => detectBot(o),
  slidingWindow: (o: unknown) => slidingWindow(o),
}));

import { createArcjetGuard, REGIONS_RULES } from './guard';

const req = new Request('http://localhost/api/analyze', { method: 'POST' });

function decision(over: {
  errored?: boolean;
  denied?: boolean;
  reason?: Record<string, unknown>;
  message?: string;
}) {
  return {
    isErrored: () => over.errored ?? false,
    isDenied: () => over.denied ?? false,
    reason: {
      isRateLimit: () => false,
      isBot: () => false,
      isShield: () => false,
      isError: () => over.errored ?? false,
      message: over.message,
      ...over.reason,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('createArcjetGuard (AC-4, AC-5, AC-10)', () => {
  it('is unconfigured without a key, and never calls Arcjet', async () => {
    const guard = createArcjetGuard(() => undefined);
    expect(await guard(req)).toEqual({ kind: 'unconfigured' });
    expect(await createArcjetGuard(() => '  ')(req)).toEqual({ kind: 'unconfigured' });
    expect(protect).not.toHaveBeenCalled();
  });

  it('configures shield, bot deny all and both sliding windows, all LIVE', async () => {
    protect.mockResolvedValue(decision({}));
    await createArcjetGuard(() => 'ajkey_test')(req);
    expect(arcjetFactory).toHaveBeenCalledTimes(1);
    expect(shield).toHaveBeenCalledWith({ mode: 'LIVE' });
    expect(detectBot).toHaveBeenCalledWith({ mode: 'LIVE', allow: [] });
    expect(slidingWindow).toHaveBeenCalledWith({ mode: 'LIVE', interval: '60s', max: 10 });
    expect(slidingWindow).toHaveBeenCalledWith({ mode: 'LIVE', interval: '24h', max: 60 });
  });

  it('builds the client once across requests', async () => {
    protect.mockResolvedValue(decision({}));
    const guard = createArcjetGuard(() => 'ajkey_test');
    await guard(req);
    await guard(req);
    expect(arcjetFactory).toHaveBeenCalledTimes(1);
    expect(protect).toHaveBeenCalledTimes(2);
  });

  it('allows an allowed decision', async () => {
    protect.mockResolvedValue(decision({}));
    expect(await createArcjetGuard(() => 'k')(req)).toEqual({ kind: 'allow' });
  });

  it.each(['[unauthenticated] unauthorized', '[permission_denied] key not allowed'])(
    'fails closed when Arcjet rejects the key: %s',
    async (message) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      protect.mockResolvedValue(decision({ errored: true, message }));
      expect(await createArcjetGuard(() => 'k')(req)).toEqual({ kind: 'key_rejected' });
    },
  );

  it.each(['[unavailable] upstream down', '[deadline_exceeded] timeout', '[internal] boom'])(
    'fails open on a known transient error: %s',
    async (message) => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      protect.mockResolvedValue(decision({ errored: true, message }));
      expect(await createArcjetGuard(() => 'k')(req)).toEqual({ kind: 'error' });
      expect(spy).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    '[invalid_argument] bad request',
    '[failed_precondition] not ready',
    '[not_found] no such site',
    '[resource_exhausted] quota',
    '[cancelled] cancelled',
    '[something_new] a code we have never seen',
    'unable to generate fingerprint: error generating identifier - requested `ip` characteristic but the `ip` value was empty',
    undefined,
  ])('fails closed on any other Arcjet error: %s', async (message) => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    protect.mockResolvedValue(decision({ errored: true, message }));
    expect(await createArcjetGuard(() => 'k')(req)).toEqual({ kind: 'config' });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('logs only the Arcjet error code at error level', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    protect.mockResolvedValue(decision({ errored: true, message: '[unavailable] x' }));
    await createArcjetGuard(() => 'k')(req);
    expect(JSON.parse(spy.mock.calls[0]![0] as string)).toEqual({
      route: 'analyze',
      arcjetErrorCode: 'unavailable',
    });
  });

  it('fails open when protect throws', async () => {
    protect.mockRejectedValue(new Error('network'));
    expect(await createArcjetGuard(() => 'k')(req)).toEqual({ kind: 'error' });
  });

  it.each([
    [60, 'minute', 12.2, 13],
    [86_400, 'day', 7200, 7200],
    [60, 'minute', 0, 1],
  ] as const)(
    'maps a %s s rate limit to the %s window with Retry-After',
    async (window, name, reset, retry) => {
      protect.mockResolvedValue(
        decision({ denied: true, reason: { isRateLimit: () => true, window, reset } }),
      );
      expect(await createArcjetGuard(() => 'k')(req)).toEqual({
        kind: 'deny',
        cause: 'rate',
        window: name,
        retryAfterSeconds: retry,
      });
    },
  );

  it('maps a bot denial', async () => {
    protect.mockResolvedValue(decision({ denied: true, reason: { isBot: () => true } }));
    expect(await createArcjetGuard(() => 'k')(req)).toEqual({ kind: 'deny', cause: 'bot' });
  });

  it('maps shield and any other denial to a plain deny', async () => {
    protect.mockResolvedValue(decision({ denied: true, reason: { isShield: () => true } }));
    expect(await createArcjetGuard(() => 'k')(req)).toEqual({ kind: 'deny', cause: 'shield' });
    protect.mockResolvedValue(decision({ denied: true }));
    expect(await createArcjetGuard(() => 'k')(req)).toEqual({ kind: 'deny', cause: 'shield' });
  });

  it('a route can pass its own rule set: regions has shield and 60/min, no bot rule', async () => {
    protect.mockResolvedValue(decision({}));
    await createArcjetGuard(() => 'k', REGIONS_RULES, 'regions')(req);
    expect(detectBot).not.toHaveBeenCalled();
    expect(shield).toHaveBeenCalledWith({ mode: 'LIVE' });
    expect(slidingWindow).toHaveBeenCalledTimes(1);
    expect(slidingWindow).toHaveBeenCalledWith({ mode: 'LIVE', interval: '60s', max: 60 });
  });

  it('logs the route name it was given when Arcjet errors', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    protect.mockResolvedValue(decision({ errored: true, message: '[unavailable] x' }));
    await createArcjetGuard(() => 'k', REGIONS_RULES, 'regions')(req);
    expect(spy).toHaveBeenCalledWith(
      JSON.stringify({ route: 'regions', arcjetErrorCode: 'unavailable' }),
    );
  });
});
