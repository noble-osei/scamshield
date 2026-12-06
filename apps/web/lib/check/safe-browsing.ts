import type { Assessment, LinkInfo } from '@scamshield/core';

/**
 * Google Safe Browsing wording and expiry rules for /result (specs web/0003 AC-11/AC-12 and
 * web/0004 AC-9/AC-10). Kept out of `COPY` on purpose: the mandated Google sentences contain the
 * words "safe" and "Safe Browsing", which the banned word scan over `COPY` rejects everywhere else.
 */

export type SafeBrowsingThreat =
  'SOCIAL_ENGINEERING' | 'MALWARE' | 'POTENTIALLY_HARMFUL_APPLICATION' | 'UNWANTED_SOFTWARE';

/**
 * A link as core returns it, plus the two fields web/0004 adds. They are optional and read
 * defensively, so this works before and after core's `LinkInfo` carries them.
 */
export type SafeBrowsingLink = LinkInfo & {
  safeBrowsingThreat?: SafeBrowsingThreat;
  safeBrowsingExpiresAt?: string;
};

export const ADVISORY_URL = 'https://developers.google.com/safe-browsing/v4/advisory';
export const ADVISORY_TEXT = 'Advisory provided by Google';

const BODY =
  "Google Safe Browsing lists this link as potentially unsafe. Protection isn't perfect: some risky sites aren't listed, and some safe sites are listed in error.";

const WARNINGS: Record<
  SafeBrowsingThreat,
  { title: string; learnMore: { label: string; href: string } }
> = {
  SOCIAL_ENGINEERING: {
    title: 'Suspected deceptive site',
    learnMore: { label: 'antiphishing.org', href: 'https://www.antiphishing.org' },
  },
  MALWARE: {
    title: 'This site may harm your device',
    learnMore: {
      label: 'Google Search Central: malware',
      href: 'https://developers.google.com/search/docs/monitor-debug/security/malware',
    },
  },
  POTENTIALLY_HARMFUL_APPLICATION: {
    title: 'This site may contain harmful programs',
    learnMore: {
      label: 'Google Unwanted Software Policy',
      href: 'https://www.google.com/about/unwanted-software-policy.html',
    },
  },
  UNWANTED_SOFTWARE: {
    title: 'This site may contain harmful programs',
    learnMore: {
      label: 'Google Unwanted Software Policy',
      href: 'https://www.google.com/about/unwanted-software-policy.html',
    },
  },
};

/** Used when a flagged link carries no threat type (a result from before web/0004's fields). */
const GENERIC_FLAGGED = {
  title: 'Suspected unsafe site',
  body: "Google Safe Browsing lists this link as possibly harmful. Protection isn't perfect.",
} as const;

export const SB_NOT_FLAGGED = "Not found on known unsafe site lists. That isn't a guarantee.";
export const SB_UNAVAILABLE = "We couldn't check unsafe site lists for this link.";

/** web/0004 AC-10: always visible near the submit button on /check. */
export const SB_NOTICE =
  "Link checks use Google Safe Browsing. Google works to keep its lists accurate but can't guarantee them: some risky sites may not be listed, and some safe sites may be listed in error.";

export const EXPIRED_BANNER =
  'Part of this result has expired. Check again to see the current Google Safe Browsing status.';

export type SafeBrowsingLine =
  | {
      kind: 'flagged';
      title: string;
      body: string;
      learnMore: { label: string; href: string } | null;
    }
  | { kind: 'not-flagged'; text: string }
  | { kind: 'unavailable'; text: string };

/** A Google match may only be shown while its cached response is valid (web/0004 AC-9). */
export function matchExpired(link: SafeBrowsingLink, now: number): boolean {
  if (link.safeBrowsing !== 'flagged') return false;
  const at = link.safeBrowsingExpiresAt ? Date.parse(link.safeBrowsingExpiresAt) : NaN;
  // No usable expiry means we can't show that the match is still valid, so it counts as expired.
  return !(at > now);
}

export function hasExpiredMatch(assessment: Pick<Assessment, 'links'>, now: number): boolean {
  return assessment.links.some((l) => matchExpired(l, now));
}

/** The earliest future expiry among flagged links, so the page can switch when it passes. */
export function nextExpiry(assessment: Pick<Assessment, 'links'>, now: number): number | null {
  let next: number | null = null;
  for (const l of assessment.links as SafeBrowsingLink[]) {
    if (l.safeBrowsing !== 'flagged' || !l.safeBrowsingExpiresAt) continue;
    const at = Date.parse(l.safeBrowsingExpiresAt);
    if (at > now && (next === null || at < next)) next = at;
  }
  return next;
}

/** The Safe Browsing line for a link card. Only call for an unexpired match when flagged. */
export function safeBrowsingLine(link: SafeBrowsingLink): SafeBrowsingLine {
  if (link.safeBrowsing === 'flagged') {
    const w = link.safeBrowsingThreat ? WARNINGS[link.safeBrowsingThreat] : null;
    return w
      ? { kind: 'flagged', title: w.title, body: BODY, learnMore: w.learnMore }
      : { kind: 'flagged', ...GENERIC_FLAGGED, learnMore: null };
  }
  if (link.safeBrowsing === 'not-flagged') return { kind: 'not-flagged', text: SB_NOT_FLAGGED };
  return { kind: 'unavailable', text: SB_UNAVAILABLE };
}
