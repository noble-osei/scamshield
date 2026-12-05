export type ClassifiedInput = { kind: 'url'; url: string } | { kind: 'text'; text: string };

const BARE_DOMAIN_WITH_PATH = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?\/\S*$/i;

function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    const u = new URL(value);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.');
  } catch {
    return false;
  }
}

/**
 * Smart input (spec web/0002 AC-2): a single http(s) URL, or a bare domain with a path, and
 * nothing else, is sent as `url`. Everything else is sent as `text`. Never both. The value is sent
 * as typed (trimmed) because /result highlights against the exact string submitted.
 */
export function classifyInput(raw: string): ClassifiedInput {
  const value = raw.trim();
  if (isHttpUrl(value) || BARE_DOMAIN_WITH_PATH.test(value)) return { kind: 'url', url: value };
  return { kind: 'text', text: value };
}
