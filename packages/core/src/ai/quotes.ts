import type { Span } from '../types';

export interface LocatedQuote extends Span {
  /** The exact slice of the original text, so `text === original.slice(start, end)`. */
  text: string;
}

interface Normalized {
  text: string;
  /** For each UTF-16 unit of `text`: start/end offsets into the original. */
  starts: number[];
  ends: number[];
}

/**
 * docs/specs/p1-engine.md §2 normalization: NFKC, lower-case, collapse whitespace. Keeps a map
 * back to offsets in the ORIGINAL text, because NFKC can change string length.
 */
/** Combining marks and conjoining Hangul jamo attach to the preceding character when composing. */
const CONTINUES_CLUSTER = /^[\p{M}\u1160-\u11FF]$/u;

/** Splits into chunks that normalize independently: a starter plus any combining marks after it. */
function normalizationChunks(input: string): Array<{ text: string; offset: number }> {
  const chunks: Array<{ text: string; offset: number }> = [];
  let offset = 0;
  for (const ch of input) {
    const last = chunks[chunks.length - 1];
    if (last && CONTINUES_CLUSTER.test(ch)) last.text += ch;
    else chunks.push({ text: ch, offset });
    offset += ch.length;
  }
  return chunks;
}

/**
 * docs/specs/p1-engine.md §2 normalization: NFKC, lower-case, collapse whitespace. Keeps a map
 * back to offsets in the ORIGINAL text, because NFKC can change string length. Normalizes per
 * starter+marks cluster (not per code point) so "e" + U+0301 composes to "é" like the whole string.
 */
function normalizeWithMap(input: string): Normalized {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let prevSpace = false;
  for (const chunk of normalizationChunks(input)) {
    const offset = chunk.offset;
    const next = offset + chunk.text.length;
    for (const c of chunk.text.normalize('NFKC').toLowerCase()) {
      if (/\s/u.test(c)) {
        if (prevSpace) {
          // Extend the single collapsed space over the whole whitespace run.
          ends[ends.length - 1] = next;
          continue;
        }
        prevSpace = true;
        text += ' ';
        starts.push(offset);
        ends.push(next);
      } else {
        prevSpace = false;
        text += c;
        for (let k = 0; k < c.length; k++) {
          starts.push(offset);
          ends.push(next);
        }
      }
    }
  }
  return { text, starts, ends };
}

function normalizeQuote(quote: string): string {
  return normalizeWithMap(quote).text.trim();
}

/**
 * Finds `quote` in `original` after normalization and returns its offsets in the original, or
 * null when it does not occur (empty quotes never match).
 */
export function locateQuote(original: string, quote: string): LocatedQuote | null {
  const q = normalizeQuote(quote);
  if (q.length === 0) return null;
  const n = normalizeWithMap(original);
  const idx = n.text.indexOf(q);
  if (idx < 0) return null;
  const start = n.starts[idx];
  const end = n.ends[idx + q.length - 1];
  if (start === undefined || end === undefined) return null;
  return { start, end, text: original.slice(start, end) };
}
