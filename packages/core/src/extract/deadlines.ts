import type { ExtractedDeadline } from '../types';
import { overlaps, toTextSpan, type Located, type NormalizedText } from './normalize';
import { NUMBER_WORD_PATTERN, parseCount, unitSeconds } from './numbers';

/** Relative windows longer than this are not treated as time pressure (e.g. "within 7 days"). */
export const MAX_PRESSURE_WINDOW_SECONDS = 72 * 3600;

const WINDOW = new RegExp(
  String.raw`\b(?:within|in)\s+(?:the\s+next\s+)?(\d+|${NUMBER_WORD_PATTERN})\s*(seconds?|minutes?|mins?|hours?|hrs?|days?)\b(?!\s*-\s*\d)(?!\s+(?:working|business))`,
  'g',
);
// The lookbehind rejects the end of a range: "2-3 hours left" is not "3 hours left".
const LEFT = new RegExp(
  String.raw`(?<!\d\s*-\s*)\b(\d+|${NUMBER_WORD_PATTERN})\s*(minutes?|mins?|hours?|hrs?)\s+(?:left|remaining)\b`,
  'g',
);
const DATE =
  /\b(?:before|by)\s+(?:this\s+|next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|tonight|midnight|noon|end of (?:the )?(?:day|week|month)|close of business|cob|eod|\d{1,2}(?::\d{2})?\s?(?:am|pm))\b/g;
const URGENCY =
  /\b(?:today only|act (?:now|fast|immediately|quickly)|right now|immediately|urgent(?:ly)?|asap|final notice|final warning|last chance|last warning|limited time|hurry|slots? (?:are |is )?(?:limited|closing)|closing (?:tonight|today|soon)|ends? (?:today|tonight|soon)|expires? (?:today|tonight|soon)|don'?t delay|without delay|time[- ]sensitive|immediate action)\b/g;
const VERB_THEN_NOW =
  /\b(?:pay|send|reply|call|click|verify|update|claim|respond|confirm|register|apply|log ?in|buy|join|invest|order|deposit)\b[^.!?\n]{0,25}?\b(?:today|tonight|now)\b/g;

export function findDeadlines(n: NormalizedText): Array<Located<ExtractedDeadline>> {
  const out: Array<Located<ExtractedDeadline>> = [];
  const add = (ns: number, ne: number, kind: ExtractedDeadline['kind'], seconds?: number) => {
    if (out.some((o) => overlaps(ns, ne, o.ns, o.ne))) return;
    const item: ExtractedDeadline = { ...toTextSpan(n, ns, ne), kind };
    if (seconds !== undefined) item.seconds = seconds;
    out.push({ item, ns, ne });
  };

  for (const re of [WINDOW, LEFT]) {
    for (const m of n.text.matchAll(re)) {
      const count = parseCount(m[1] ?? '');
      const seconds = count * unitSeconds(m[2] ?? '');
      if (Number.isNaN(seconds) || seconds > MAX_PRESSURE_WINDOW_SECONDS) continue;
      add(m.index, m.index + m[0].length, 'window', seconds);
    }
  }
  for (const m of n.text.matchAll(DATE)) add(m.index, m.index + m[0].length, 'date');
  for (const m of n.text.matchAll(URGENCY)) add(m.index, m.index + m[0].length, 'urgency');
  for (const m of n.text.matchAll(VERB_THEN_NOW)) add(m.index, m.index + m[0].length, 'urgency');
  return out.sort((a, b) => a.ns - b.ns);
}
