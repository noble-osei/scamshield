import type { Span, TextSpan } from '../types';

/**
 * Normalized view of a text that remembers where every character came from, so matches found
 * on the normalized text can be reported as offsets into the ORIGINAL text.
 *
 * Normalization: NFKC, lower-case, drop zero-width/soft-hyphen characters, collapse whitespace
 * runs to one space (one newline if the run contains a line break, so sentence boundaries survive).
 */
export interface NormalizedText {
  original: string;
  text: string;
  /** For each UTF-16 unit of `text`: start offset of its source code point in `original`. */
  starts: number[];
  /** For each UTF-16 unit of `text`: end offset (exclusive) of its source code point(s). */
  ends: number[];
}

const INVISIBLE = /^[\u200B-\u200D\u2060\uFEFF\u00AD]$/;
const LINE_BREAK = /[\n\r\u2028\u2029]/;

export function normalizeText(original: string): NormalizedText {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;

  for (const cp of original) {
    const start = offset;
    const end = offset + cp.length;
    offset = end;

    const norm = cp.normalize('NFKC').toLowerCase();
    if (norm === '' || INVISIBLE.test(norm)) continue;

    if (/^\s+$/.test(norm)) {
      const last = text.length - 1;
      const lastCh = text[last];
      if (lastCh === ' ' || lastCh === '\n') {
        ends[last] = end; // extend the collapsed run
        if (lastCh === ' ' && LINE_BREAK.test(norm)) text = text.slice(0, last) + '\n';
        continue;
      }
      text += LINE_BREAK.test(norm) ? '\n' : ' ';
      starts.push(start);
      ends.push(end);
      continue;
    }

    for (let i = 0; i < norm.length; i++) {
      text += norm[i];
      starts.push(start);
      ends.push(end);
    }
  }
  return { original, text, starts, ends };
}

/** Map a range of the normalized text back to a span of the original text. */
export function toOriginalSpan(n: NormalizedText, s: number, e: number): Span {
  const start = n.starts[s] ?? 0;
  const end = n.ends[Math.max(s, e - 1)] ?? start;
  return { start, end };
}

/** Same as `toOriginalSpan` but also carries the original slice. */
export function toTextSpan(n: NormalizedText, s: number, e: number): TextSpan {
  const span = toOriginalSpan(n, s, e);
  return { ...span, text: n.original.slice(span.start, span.end) };
}

/** A located item: the public item plus its range in the normalized text. */
export interface Located<T> {
  item: T;
  ns: number;
  ne: number;
}

/** Sentence ranges in the normalized text. A '.' inside "1.99" or "a.com" does not end a sentence. */
export function splitSentences(n: NormalizedText): Array<{ s: number; e: number }> {
  const out: Array<{ s: number; e: number }> = [];
  const t = n.text;
  let s = 0;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    const next = t[i + 1];
    const boundary =
      ch === '\n' ||
      ((ch === '.' || ch === '!' || ch === '?') && (next === undefined || /\s/.test(next)));
    if (boundary) {
      let e = i + 1;
      while ((t[e] === '.' || t[e] === '!' || t[e] === '?') && e < t.length) e++;
      if (t.slice(s, e).trim() !== '') out.push({ s, e });
      s = e;
      i = e - 1;
    }
  }
  if (t.slice(s).trim() !== '') out.push({ s, e: t.length });
  return out;
}

export function sentenceEnd(sentences: Array<{ s: number; e: number }>, index: number): number {
  for (const sent of sentences) if (index >= sent.s && index < sent.e) return sent.e;
  return index;
}

export function overlaps(aS: number, aE: number, bS: number, bE: number): boolean {
  return aS < bE && bS < aE;
}
