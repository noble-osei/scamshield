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

function registrableOf(host: string): string {
  return getDomain(host) ?? host;
}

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
function labelMatches(token: string, brandLabel: string): boolean {
  const n = [...brandLabel].length;
  if (n <= 2) return false;
  if (n <= 4) return token === brandLabel;
  return withinOneEdit(token, brandLabel);
}

const isOwnDomain = (host: string, registrable: string, domain: string) => {
  const d = normalizeHost(domain);
  return registrable === d || host === d || host.endsWith(`.${d}`);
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

  const ownSite = brands.some((b) =>
    b.domains.some((d) => isOwnDomain(ascii, registrableDomain, d)),
  );
  if (ownSite) return { registrableDomain, shortener };

  const label = foldHomoglyphs(decodeHost(registrableDomain).split('.')[0] ?? '');
  const tokens = new Set([label, ...label.split('-')].filter((t) => t.length > 0));
  for (const brand of brands) {
    for (const domain of brand.domains) {
      const brandLabel = foldHomoglyphs(
        decodeHost(registrableOf(normalizeHost(domain))).split('.')[0] ?? '',
      );
      if ([...tokens].some((t) => labelMatches(t, brandLabel))) {
        return { registrableDomain, lookalikeOf: brand.name, shortener };
      }
    }
  }
  return { registrableDomain, shortener };
}
