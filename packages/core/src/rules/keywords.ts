import type { TextEvidenceLike } from './types';
import { toTextSpan, type NormalizedText } from '../extract/normalize';

const WORD_CHAR = /[\p{L}\p{N}]/u;
const escapeChar = (ch: string) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Compile a catalog keyword or name into a word-boundary regex over NORMALIZED text
 * (NFKC, lower-case). A boundary is only required on a side that starts/ends with a letter or
 * digit, so "% weekly", "@gmail.com" and "earn $" still work, while "pin" never matches "spinning".
 * Spaces match any whitespace run; straight and curly apostrophes are interchangeable.
 */
export function compilePhrase(phrase: string): RegExp | null {
  const normalized = phrase.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
  const chars = [...normalized];
  const first = chars[0];
  const last = chars[chars.length - 1];
  if (first === undefined || last === undefined) return null;

  const body = chars
    .map((ch) => {
      if (ch === ' ') return String.raw`\s+`;
      if (ch === "'" || ch === '’' || ch === '‘') return "['’‘]";
      return escapeChar(ch);
    })
    .join('');
  const before = WORD_CHAR.test(first) ? String.raw`(?<![\p{L}\p{N}])` : '';
  const after = WORD_CHAR.test(last) ? String.raw`(?![\p{L}\p{N}])` : '';
  return new RegExp(before + body + after, 'giu');
}

/** First occurrence of a phrase, as a span of the ORIGINAL text. */
export function findPhrase(n: NormalizedText, phrase: string): TextEvidenceLike | undefined {
  const re = compilePhrase(phrase);
  if (!re) return undefined;
  const m = re.exec(n.text);
  if (!m) return undefined;
  const span = toTextSpan(n, m.index, m.index + m[0].length);
  return { kind: 'text', quote: span.text, start: span.start, end: span.end };
}
