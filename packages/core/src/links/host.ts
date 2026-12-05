/**
 * The host a browser would open for a link, from the WHATWG URL parser (core may use the global
 * URL class: it parses text, it opens nothing). Backslashes that delimit the authority and
 * userinfo tricks resolve the way a browser resolves them, which the extractor's string
 * splitting does not always do. Returns undefined when the text does not parse.
 *
 * Normalised like the extractor's host: lower case, no leading `www.`, no trailing dot. An IDN
 * host comes back in its punycode form, which `checkDomain` decodes.
 */
export function parseHost(link: string): string | undefined {
  const trimmed = link.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return normalisedHostname(withScheme);
}

/**
 * The host of a redirect destination (`UrlIntelClient.finalUrl`). Strict: no scheme inference, so a
 * relative or scheme-less value (`/login`, `evil`) is not read as a hostname. Only absolute
 * `http:` / `https:` URLs with a non-empty hostname count; anything else is undefined.
 */
export function parseFinalHost(finalUrl: string): string | undefined {
  return normalisedHostname(finalUrl, true);
}

function normalisedHostname(href: string, httpOnly = false): string | undefined {
  try {
    const url = new URL(href);
    if (httpOnly && url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    const host = url.hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/\.$/, '');
    return host.length > 0 ? host : undefined;
  } catch {
    return undefined;
  }
}

/** The WHATWG host of a submitted link, or the extractor's own host when the link will not parse. */
export function hostForCheck(link: string, extractedHost: string): string {
  return parseHost(link) ?? extractedHost;
}
