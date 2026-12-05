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

/**
 * A negator applies only to the keyword it directly precedes ("not guaranteed", "are not really
 * guaranteed"), or to the thing a warning tells you not to hand over ("never share your OTP").
 * Anything else between the negator and the keyword breaks it: "cannot lose with guaranteed
 * returns" and "don't worry, guaranteed profit" still match.
 */
const NEGATOR = String.raw`(?:not|never|no need to|cannot|can['’‘]t|isn['’‘]t|aren['’‘]t|don['’‘]t|doesn['’‘]t|won['’‘]t|do not|does not|will not|would not)`;
const NEGATED_BEFORE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])${NEGATOR}\s+(?:(?:be|been|always|really|necessarily|ever)\s+|(?:share|give|send|tell|reveal|disclose|provide)\s+(?:(?:your|the|this|any|a)\s+)?)?$`,
  'u',
);

function negatedAt(text: string, index: number): boolean {
  return NEGATED_BEFORE.test(text.slice(Math.max(0, index - 40), index));
}

/**
 * First occurrence of a phrase, as a span of the ORIGINAL text. With `skipNegated` (indicator
 * keywords) a match right after a negator is ignored; official-list names never use it, so "do not
 * trust Yepbit" still matches the name.
 */
export function findPhrase(
  n: NormalizedText,
  phrase: string,
  options: { skipNegated?: boolean } = {},
): TextEvidenceLike | undefined {
  const re = compilePhrase(phrase);
  if (!re) return undefined;
  for (const m of n.text.matchAll(re)) {
    if (options.skipNegated && negatedAt(n.text, m.index)) continue;
    const span = toTextSpan(n, m.index, m.index + m[0].length);
    return { kind: 'text', quote: span.text, start: span.start, end: span.end };
  }
  return undefined;
}
