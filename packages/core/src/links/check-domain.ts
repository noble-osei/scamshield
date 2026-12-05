import { getDomain } from 'tldts';
import type { Brand } from '../schemas/catalog';
import { foldHomoglyphs } from './homoglyphs';
import { decodeHost } from './punycode';

export interface DomainCheck {
  /** The name a person can buy (public suffix list), lower case, as the browser sends it. */
  registrableDomain: string;
  /** Name of the brand this address imitates, when it does. */
  lookalikeOf?: string;
  shortener: boolean;
}

const normalizeHost = (host: string) => host.trim().toLowerCase().replace(/\.$/, '');

/**
 * Private suffixes count (`s3.amazonaws.com`, `github.io`, `blogspot.com`, `web.app`), so the
 * part a phisher chose is the first label, not the platform's name.
 */
function registrableOf(host: string): string {
  return getDomain(host, { allowPrivateDomains: true }) ?? host;
}

/** Same address in one spelling (lower case, punycode decoded), no homoglyph folding. */
const canonical = (host: string) => decodeHost(normalizeHost(host));

/**
 * Words that make a short brand label (3 or 4 letters) worth flagging: a bare `ups` or `live` in
 * a domain is usually an ordinary word, `ups-delivery-pay` is not.
 */
const PHISHING_TOKENS: ReadonlySet<string> = new Set([
  'login',
  'signin',
  'secure',
  'verify',
  'account',
  'update',
  'support',
  'help',
  'pay',
  'payment',
  'bonus',
  'promo',
  'reward',
  'gift',
  'refund',
  'wallet',
  'momo',
  'bank',
  'alert',
  'claim',
]);

/** True when a and b differ by at most one insert, delete or substitution. */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** Brand label (first label of its registrable domain) matched by a host token, per AC-2. */
function labelMatches(token: string, brandLabel: string, hasPhishingToken: boolean): boolean {
  const n = [...brandLabel].length;
  if (n <= 2) return false;
  if (n <= 4) return hasPhishingToken && token === brandLabel;
  return withinOneEdit(token, brandLabel);
}

/** The host is the brand's own domain or a subdomain of it, compared in canonical form. */
const isOwnDomain = (host: string, domain: string) => {
  const h = canonical(host);
  const d = canonical(domain);
  return h === d || h.endsWith(`.${d}`);
};

/**
 * Pure address checks, no network. Is the host a brand's own site, does its registrable domain
 * imitate a brand (token level, after folding lookalike characters), is it a known shortener.
 */
export function checkDomain(
  host: string,
  brands: readonly Brand[],
  shorteners: readonly string[],
): DomainCheck {
  const ascii = normalizeHost(host);
  const registrableDomain = registrableOf(ascii);
  const shortener = shorteners.some((s) => normalizeHost(s) === registrableDomain);

  const ownSite = brands.some((b) => b.domains.some((d) => isOwnDomain(ascii, d)));
  if (ownSite) return { registrableDomain, shortener };

  const label = foldHomoglyphs(decodeHost(registrableDomain).split('.')[0] ?? '');
  const labelTokens = label.split('-').filter((t) => t.length > 0);
  const tokens = new Set([label, ...labelTokens].filter((t) => t.length > 0));
  const hasPhishingToken = labelTokens.some((t) => PHISHING_TOKENS.has(t));
  for (const brand of brands) {
    for (const domain of brand.domains) {
      const brandLabel = foldHomoglyphs(
        decodeHost(registrableOf(normalizeHost(domain))).split('.')[0] ?? '',
      );
      if ([...tokens].some((t) => labelMatches(t, brandLabel, hasPhishingToken))) {
        return { registrableDomain, lookalikeOf: brand.name, shortener };
      }
    }
  }
  return { registrableDomain, shortener };
}
