import { describe, expect, it } from 'vitest';
import {
  ADVISORY_TEXT,
  SB_NOTICE,
  hasExpiredMatch,
  matchExpired,
  nextExpiry,
  safeBrowsingLine,
  type SafeBrowsingLink,
} from './safe-browsing';

const NOW = Date.parse('2026-12-06T12:00:00Z');
const link = (over: Partial<SafeBrowsingLink> = {}): SafeBrowsingLink => ({
  input: 'http://bad.example/x',
  hops: 0,
  domain: 'bad.example',
  shortener: false,
  safeBrowsing: 'flagged',
  safeBrowsingThreat: 'SOCIAL_ENGINEERING',
  safeBrowsingExpiresAt: '2026-12-06T12:05:00Z',
  ...over,
});

describe('expiry (web/0004 AC-9)', () => {
  it('is valid while the expiry is in the future', () => {
    expect(matchExpired(link(), NOW)).toBe(false);
  });
  it('is expired at and after the expiry time', () => {
    expect(matchExpired(link({ safeBrowsingExpiresAt: '2026-12-06T12:00:00Z' }), NOW)).toBe(true);
    expect(matchExpired(link({ safeBrowsingExpiresAt: '2026-12-06T11:00:00Z' }), NOW)).toBe(true);
  });
  it('treats a flagged link with no usable expiry as expired', () => {
    const rest: Partial<SafeBrowsingLink> = link();
    delete rest.safeBrowsingExpiresAt;
    expect(matchExpired(rest as SafeBrowsingLink, NOW)).toBe(true);
    expect(matchExpired(link({ safeBrowsingExpiresAt: 'nonsense' }), NOW)).toBe(true);
  });
  it('never expires a link that was not flagged', () => {
    expect(matchExpired(link({ safeBrowsing: 'not-flagged' }), NOW)).toBe(false);
    expect(matchExpired(link({ safeBrowsing: 'unavailable' }), NOW)).toBe(false);
  });
  it('hasExpiredMatch is true when any link expired', () => {
    expect(hasExpiredMatch({ links: [link(), link({ safeBrowsing: 'not-flagged' })] }, NOW)).toBe(
      false,
    );
    expect(
      hasExpiredMatch(
        { links: [link(), link({ safeBrowsingExpiresAt: '2026-12-06T11:59:59Z' })] },
        NOW,
      ),
    ).toBe(true);
  });
  it('nextExpiry is the earliest future expiry', () => {
    const links = [
      link({ safeBrowsingExpiresAt: '2026-12-06T12:09:00Z' }),
      link({ safeBrowsingExpiresAt: '2026-12-06T12:02:00Z' }),
      link({ safeBrowsing: 'not-flagged' }),
    ];
    expect(nextExpiry({ links }, NOW)).toBe(Date.parse('2026-12-06T12:02:00Z'));
    expect(nextExpiry({ links: [link({ safeBrowsing: 'not-flagged' })] }, NOW)).toBeNull();
  });
});

describe('Safe Browsing wording (web/0004 table, web/0003 AC-12)', () => {
  it.each([
    ['SOCIAL_ENGINEERING', 'Suspected deceptive site', 'antiphishing.org'],
    ['MALWARE', 'This site may harm your device', 'Google Search Central: malware'],
    [
      'POTENTIALLY_HARMFUL_APPLICATION',
      'This site may contain harmful programs',
      'Unwanted Software',
    ],
    ['UNWANTED_SOFTWARE', 'This site may contain harmful programs', 'Unwanted Software'],
  ] as const)('%s', (threat, title, learn) => {
    const l = safeBrowsingLine(link({ safeBrowsingThreat: threat }));
    expect(l).toMatchObject({ kind: 'flagged', title });
    if (l.kind === 'flagged') {
      expect(l.body).toContain("Protection isn't perfect");
      expect(l.learnMore?.label).toContain(learn);
      expect(l.learnMore?.href).toMatch(/^https:\/\//);
    }
  });
  it('uses the generic warning when the threat type is missing', () => {
    const rest: Partial<SafeBrowsingLink> = link();
    delete rest.safeBrowsingThreat;
    const l = safeBrowsingLine(rest as SafeBrowsingLink);
    expect(l).toMatchObject({ kind: 'flagged', title: 'Suspected unsafe site', learnMore: null });
  });
  it('not-flagged and unavailable carry no warning', () => {
    expect(safeBrowsingLine(link({ safeBrowsing: 'not-flagged' }))).toEqual({
      kind: 'not-flagged',
      text: "Not found on known unsafe site lists. That isn't a guarantee.",
    });
    expect(safeBrowsingLine(link({ safeBrowsing: 'unavailable' }))).toEqual({
      kind: 'unavailable',
      text: "We couldn't check unsafe site lists for this link.",
    });
  });
  it('has the exact notice and attribution text', () => {
    expect(ADVISORY_TEXT).toBe('Advisory provided by Google');
    expect(SB_NOTICE).toBe(
      "Link checks use Google Safe Browsing. Google works to keep its lists accurate but can't guarantee them: some risky sites may not be listed, and some safe sites may be listed in error.",
    );
  });
});
