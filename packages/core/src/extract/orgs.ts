import type { ExtractedEmail, ExtractedOrg, ExtractedUrl } from '../types';
import { overlaps, toTextSpan, type Located, type NormalizedText } from './normalize';

/** The part of a catalog brand the extractor needs. */
export interface BrandInput {
  name: string;
  domains: readonly string[];
}

const GENERIC_LABELS = new Set(['ghana', 'www', 'com', 'gov', 'org', 'net', 'co', 'gh']);
// Generic second-level labels ('mtn.com.gh', 'ghana.gov.gh', 'site.co.uk').
const DOMAIN_SUFFIX = new Set(['com', 'gov', 'org', 'net', 'co', 'edu', 'ac', 'mil']);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Lower-case names a brand can be mentioned by: its name parts and its main domain label. */
export function brandAliases(brand: BrandInput): string[] {
  const names = brand.name
    .split('/')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);
  for (const d of brand.domains) {
    const labels = d.toLowerCase().split('.');
    labels.pop(); // the TLD (com, gh, io, ...)
    while (labels.length > 1 && DOMAIN_SUFFIX.has(labels[labels.length - 1] ?? '')) labels.pop();
    const label = labels[labels.length - 1];
    if (label && label.length >= 3 && !GENERIC_LABELS.has(label)) names.push(label);
  }
  return [...new Set(names)];
}

export function compileBrands(brands: readonly BrandInput[]): Array<{ brand: string; re: RegExp }> {
  const out: Array<{ brand: string; re: RegExp }> = [];
  for (const b of brands) {
    for (const alias of brandAliases(b)) {
      out.push({ brand: b.name, re: new RegExp(`(?<![a-z0-9])${escape(alias)}(?![a-z0-9])`, 'g') });
    }
  }
  return out;
}

// Leading words that start a sentence but are not part of a name.
const LEADING_STOP = new Set([
  'hi',
  'hello',
  'hey',
  'dear',
  'please',
  'kindly',
  'thanks',
  'thank',
  'your',
  'my',
  'our',
  'the',
  'this',
  'that',
  'we',
  'you',
  'join',
  'claim',
  'congratulations',
  'exclusive',
  'urgent',
  'new',
  'a',
  'an',
  'if',
  'to',
  'for',
  'in',
  'on',
  'at',
  'it',
  'is',
  'are',
  'send',
  'pay',
  'click',
  'visit',
  'call',
  'reply',
  'contact',
  'dial',
  'get',
  'buy',
  'order',
  'note',
]);

const TOKEN = String.raw`(?:[A-Z][A-Za-z0-9&'’-]*)`;
const SEQUENCE = new RegExp(
  String.raw`(?<![A-Za-z0-9])${TOKEN}(?:[ \t]+(?:(?:of|and|for|the|&)[ \t]+)?${TOKEN})+`,
  'g',
);
const SENDER = /^[\s"'“‘(]*([A-Z][\w&.'’-]{1,40}(?:[ \t]+[A-Za-z][\w&.'’-]*){0,3}):(?=\s)/;

/**
 * Organisation-like mentions. Heuristic by design: catalog brand names (reliable), a sender label
 * at the start of the text ("SecureBank:"), and runs of 2+ capitalized words (may be a person,
 * a job title or a product; the rules and the AI decide what it means).
 */
export function findOrgs(
  n: NormalizedText,
  brands: ReadonlyArray<{ brand: string; re: RegExp }>,
  blocked: ReadonlyArray<Located<ExtractedUrl> | Located<ExtractedEmail>>,
): ExtractedOrg[] {
  const original = n.original;
  const out: Array<{ s: number; e: number; org: ExtractedOrg }> = [];
  const isBlocked = (s: number, e: number) =>
    blocked.some((b) => overlaps(s, e, b.item.start, b.item.end));

  // Brands: matched on the normalized text, reported against the original.
  for (const { brand, re } of brands) {
    for (const m of n.text.matchAll(re)) {
      const span = toTextSpan(n, m.index, m.index + m[0].length);
      if (isBlocked(span.start, span.end)) continue;
      out.push({ s: span.start, e: span.end, org: { ...span, kind: 'brand', brand } });
    }
  }

  // Sender label.
  const sender = SENDER.exec(original);
  if (sender?.[1]) {
    const s = sender.index + sender[0].indexOf(sender[1]);
    out.push({
      s,
      e: s + sender[1].length,
      org: { start: s, end: s + sender[1].length, text: sender[1], kind: 'sender' },
    });
  }

  // Capitalized sequences, minus leading stop-words.
  for (const m of original.matchAll(SEQUENCE)) {
    let s = m.index;
    let text = m[0];
    for (;;) {
      const first = /^[A-Za-z0-9&'’-]+/.exec(text)?.[0];
      if (!first || !LEADING_STOP.has(first.toLowerCase())) break;
      const rest = text.slice(first.length).replace(/^[ \t]+/, '');
      s += text.length - rest.length;
      text = rest;
    }
    // Currency codes and trailing quotes are not part of a name ("Earn GHS 300", "'Design'").
    for (;;) {
      const trimmed = text
        .replace(/['’-]+$/, '')
        .replace(/[ \t]+(?:GHS|GHC|GH|USD|NGN|GBP|EUR)$/, '');
      if (trimmed === text) break;
      text = trimmed;
    }
    if (!/[ \t]/.test(text)) continue; // fewer than 2 tokens left
    const e = s + text.length;
    if (isBlocked(s, e)) continue;
    out.push({ s, e, org: { start: s, end: e, text, kind: 'proper-noun' } });
  }

  // Drop proper-noun items that are covered by the sender label.
  const strong = out.filter((o) => o.org.kind === 'sender');
  const kept = out.filter(
    (o) => o.org.kind !== 'proper-noun' || !strong.some((x) => overlaps(o.s, o.e, x.s, x.e)),
  );
  // Remove exact duplicates (same kind and span).
  const seen = new Set<string>();
  return kept
    .sort((a, b) => a.s - b.s || a.e - b.e)
    .filter((o) => {
      const key = `${o.org.kind}:${o.s}:${o.e}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((o) => o.org);
}
