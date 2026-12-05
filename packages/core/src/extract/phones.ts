import type { ExtractedPhone } from '../types';
import { overlaps, toTextSpan, type Located, type NormalizedText } from './normalize';

interface Pattern {
  kind: ExtractedPhone['kind'];
  re: RegExp;
}

// Order matters: earlier patterns win overlaps. Lookbehinds keep us out of longer digit strings.
const PATTERNS: Pattern[] = [
  // Masked numbers like 0559XXXXXX / 024XXXXXXX / 0201******
  { kind: 'masked', re: /(?<![\w+])0\d{2,3}[x*]{4,8}(?!\w)/g },
  { kind: 'ghana-intl', re: /(?<![\w+])\+?233[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}(?!\d)/g },
  { kind: 'international', re: /(?<![\w+])\+(?!233)\d{1,3}[\s-]?\d(?:[\s-]?\d){6,11}(?!\d)/g },
  { kind: 'ghana-local', re: /(?<![\w+.])0\d{2}[\s-]?\d{3}[\s-]?\d{4}(?!\w)/g },
];

function canonical(kind: ExtractedPhone['kind'], matched: string): string {
  if (kind === 'masked') return matched;
  const digits = matched.replace(/[^\d]/g, '');
  if (kind === 'ghana-local') return `+233${digits.slice(1)}`;
  return `+${digits}`;
}

export function findPhones(n: NormalizedText): Array<Located<ExtractedPhone>> {
  const out: Array<Located<ExtractedPhone>> = [];
  for (const { kind, re } of PATTERNS) {
    for (const m of n.text.matchAll(re)) {
      const ns = m.index;
      const ne = ns + m[0].length;
      if (out.some((o) => overlaps(ns, ne, o.ns, o.ne))) continue;
      const span = toTextSpan(n, ns, ne);
      out.push({ item: { ...span, kind, value: canonical(kind, m[0]) }, ns, ne });
    }
  }
  return out.sort((a, b) => a.ns - b.ns);
}
