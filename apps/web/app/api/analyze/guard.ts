import arcjet, { detectBot, shield, slidingWindow } from '@arcjet/next';

export type GuardOutcome =
  | { kind: 'allow' }
  /** Arcjet failed in a way known to be transient (`unavailable`, `deadline_exceeded`, `internal`, a thrown error). The route fails open. */
  | { kind: 'error' }
  /** Arcjet rejected our key (invalid or unauthorised). A config fault, so the route answers 503. */
  | { kind: 'key_rejected' }
  /** Any other Arcjet error (unknown code, missing client IP or fingerprint). A setup fault, so the route answers 503. */
  | { kind: 'config' }
  /** No ARCJET_KEY: the route answers 503 and never serves unprotected. */
  | { kind: 'unconfigured' }
  | { kind: 'deny'; cause: 'rate'; window: 'minute' | 'day'; retryAfterSeconds: number }
  | { kind: 'deny'; cause: 'bot' | 'shield' };

export type Guard = (request: Request) => Promise<GuardOutcome>;

/** The Arcjet rules one route runs, built lazily so tests can mock the SDK. */
export type RuleSet = () => ReturnType<typeof shield | typeof detectBot | typeof slidingWindow>[];

/** /api/analyze: calls the AI, so it is the strictest. */
export const ANALYZE_RULES: RuleSet = () => [
  shield({ mode: 'LIVE' }),
  // Deny every automated client. Manual tests must go through a browser.
  detectBot({ mode: 'LIVE', allow: [] }),
  slidingWindow({ mode: 'LIVE', interval: '60s', max: 10 }),
  slidingWindow({ mode: 'LIVE', interval: '24h', max: 60 }),
];

/** /api/regions: static data for other clients (the extension), so no bot rule and a generous limit. */
export const REGIONS_RULES: RuleSet = () => [
  shield({ mode: 'LIVE' }),
  slidingWindow({ mode: 'LIVE', interval: '60s', max: 60 }),
];

function buildClient(key: string, rules: RuleSet) {
  return arcjet({ key, rules: rules() });
}

/** Connect error codes Arcjet puts in front of the message, e.g. "[unauthenticated] unauthorized". */
const KEY_FAULT_CODES = new Set(['unauthenticated', 'permission_denied']);
/** The only Arcjet errors the route fails open on. Everything else is a fault that will not fix itself. */
const TRANSIENT_CODES = new Set(['unavailable', 'deadline_exceeded', 'internal']);

function errorCode(message: string): string {
  return /^\[([a-z_]+)\]/.exec(message)?.[1] ?? 'unknown';
}

/** A window of an hour or less is the per minute rule; the other is the per day rule. */
const MINUTE_RULE_MAX_WINDOW_SECONDS = 3600;

/** Reads the key per call so a missing key is reported on every request. The client is built once. */
export function createArcjetGuard(
  getKey: () => string | undefined,
  rules: RuleSet = ANALYZE_RULES,
  route = 'analyze',
): Guard {
  let client: ReturnType<typeof buildClient> | undefined;
  let clientKey: string | undefined;
  return async (request) => {
    const key = getKey()?.trim();
    if (!key) return { kind: 'unconfigured' };
    try {
      if (!client || clientKey !== key) {
        client = buildClient(key, rules);
        clientKey = key;
      }
      const decision = await client.protect(request);
      if (decision.isErrored()) {
        const code = decision.reason.isError() ? errorCode(decision.reason.message) : 'unknown';
        // Arcjet's own error code only, never request content.
        console.error(JSON.stringify({ route, arcjetErrorCode: code }));
        if (KEY_FAULT_CODES.has(code)) return { kind: 'key_rejected' };
        return TRANSIENT_CODES.has(code) ? { kind: 'error' } : { kind: 'config' };
      }
      if (!decision.isDenied()) return { kind: 'allow' };
      const { reason } = decision;
      if (reason.isRateLimit()) {
        return {
          kind: 'deny',
          cause: 'rate',
          window: reason.window <= MINUTE_RULE_MAX_WINDOW_SECONDS ? 'minute' : 'day',
          retryAfterSeconds: Math.max(1, Math.ceil(reason.reset)),
        };
      }
      if (reason.isBot()) return { kind: 'deny', cause: 'bot' };
      // Shield, and any other denial, is a plain 403.
      return { kind: 'deny', cause: 'shield' };
    } catch {
      return { kind: 'error' };
    }
  };
}
