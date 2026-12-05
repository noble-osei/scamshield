import type { ExtractedEmail, ExtractedUrl } from '../types';
import { overlaps, toTextSpan, type Located, type NormalizedText } from './normalize';

// Common TLDs plus the ones that show up in scam links. Bare domains must end in one of these, so
// "e.g." or "Mr.Smith" are not mistaken for domains.
const TLDS = [
  'com',
  'net',
  'org',
  'info',
  'biz',
  'edu',
  'gov',
  'mil',
  'int',
  'co',
  'io',
  'me',
  'ai',
  'app',
  'dev',
  'xyz',
  'top',
  'online',
  'site',
  'shop',
  'store',
  'live',
  'click',
  'link',
  'help',
  'support',
  'club',
  'vip',
  'pro',
  'cc',
  'tv',
  'ly',
  'gl',
  'gd',
  'gy',
  'id',
  'at',
  'us',
  'uk',
  'ng',
  'gh',
  'za',
  'ke',
  'tz',
  'ug',
  'rw',
  'ci',
  'sn',
  'cm',
  'work',
  'fun',
  'icu',
  'cyou',
  'bond',
  'cfd',
  'win',
  'loan',
  'trade',
  'tk',
  'ml',
  'ga',
  'cf',
  'gq',
  'buzz',
  'rest',
  'cam',
  'monster',
  'today',
  'life',
  'world',
  'space',
  'website',
  'tech',
  'cloud',
  'digital',
  'finance',
  'money',
  'cash',
  'bank',
  'loans',
  'fund',
  'pay',
  'page',
  'zip',
  'mov',
];
const tldAlternation = [...TLDS].sort((a, b) => b.length - a.length).join('|');

const SCHEME_RE = /(?<![a-z0-9])(?:https?:\/\/|www\.)[^\s<>"'`]+/g;
const BARE_RE = new RegExp(
  '(?<![a-z0-9@._%+/-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:' +
    tldAlternation +
    ')(?![a-z0-9-])(?!\\.[a-z0-9])(?::\\d{1,5})?(?:[/?#][^\\s<>"\'`]*)?(?![a-z0-9]*@)',
  'g',
);
const EMAIL_RE =
  /(?<![a-z0-9._%+-])[a-z0-9][a-z0-9._%+-]*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+/g;

const FREE_PROVIDERS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'ymail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
]);

const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;

const TRAILING = new Set(['.', ',', ';', ':', '!', '?', "'", '"', '»', '”', '’', ']', '}', '>']);

/** Strip trailing sentence punctuation, and an unbalanced closing parenthesis. */
function trimTrailing(raw: string): string {
  let s = raw;
  for (;;) {
    const last = s[s.length - 1];
    if (last === undefined) return s;
    if (TRAILING.has(last)) s = s.slice(0, -1);
    else if (last === ')' && !s.includes('(')) s = s.slice(0, -1);
    else return s;
  }
}

export function hostOf(raw: string): string {
  let s = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  s = s.split(/[/?#]/, 1)[0] ?? '';
  const at = s.lastIndexOf('@');
  if (at >= 0) s = s.slice(at + 1);
  return s
    .replace(/:\d+$/, '')
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '');
}

export function findEmails(n: NormalizedText): Array<Located<ExtractedEmail>> {
  const out: Array<Located<ExtractedEmail>> = [];
  for (const m of n.text.matchAll(EMAIL_RE)) {
    const ns = m.index;
    const ne = ns + m[0].length;
    const span = toTextSpan(n, ns, ne);
    const domain = m[0].slice(m[0].indexOf('@') + 1);
    out.push({ item: { ...span, domain, freeProvider: FREE_PROVIDERS.has(domain) }, ns, ne });
  }
  return out;
}

export function findUrls(
  n: NormalizedText,
  emails: Array<Located<ExtractedEmail>>,
): Array<Located<ExtractedUrl>> {
  const found: Array<{ ns: number; ne: number }> = [];
  const take = (re: RegExp, skipEmails: boolean) => {
    for (const m of n.text.matchAll(re)) {
      const ns = m.index;
      const trimmed = trimTrailing(m[0]);
      if (trimmed.length === 0) continue;
      const ne = ns + trimmed.length;
      // A scheme URL wins over an email-looking match (https://paypal.com@evil.example/).
      if (skipEmails && emails.some((e) => overlaps(ns, ne, e.ns, e.ne))) continue;
      if (found.some((f) => overlaps(ns, ne, f.ns, f.ne))) continue;
      found.push({ ns, ne });
    }
  };
  take(SCHEME_RE, false);
  take(BARE_RE, true);
  found.sort((a, b) => a.ns - b.ns);

  return found.map(({ ns, ne }) => {
    const span = toTextSpan(n, ns, ne);
    // Evidence keeps the original text; metadata comes from an NFKC-normalized copy that keeps
    // case, so fullwidth input ("ｈｔｔｐｓ://example.com/Pay") yields a real href and host.
    const value = span.text.normalize('NFKC').replace(INVISIBLE, '');
    const hasScheme = /^https?:\/\//i.test(value);
    const href = hasScheme ? value : `https://${value}`;
    return { item: { ...span, host: hostOf(value), href, hasScheme }, ns, ne };
  });
}

/** First 5 distinct hrefs (project.md §10: max 5 URLs analysed). */
export function urlsToAnalyze(urls: ExtractedUrl[], max = 5): string[] {
  const seen = new Set<string>();
  for (const u of urls) {
    if (seen.size >= max) break;
    seen.add(u.href);
  }
  return [...seen];
}
