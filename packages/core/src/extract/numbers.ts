import type { CurrencyCode, ExtractedMoney, ExtractedPercentage } from '../types';
import { overlaps, toTextSpan, type Located, type NormalizedText } from './normalize';

const AMOUNT = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;

const PREFIXED = new RegExp(
  String.raw`(?<![a-z0-9])(gh[₵¢]|ghs|ghc|us\$|usd|ngn|gbp|eur|₵|\$|₦|£|€)\s?` +
    AMOUNT +
    String.raw`(k\b|\s?million\b)?`,
  'g',
);
const SUFFIXED = new RegExp(
  String.raw`(?<![\d.,$₵£€₦a-z])` +
    AMOUNT +
    String.raw`\s?(ghana cedis?|cedis?|ghs|ghc|dollars?|usd|naira|ngn|pounds?|euros?)(?![a-z])`,
  'g',
);

function currencyOf(token: string): CurrencyCode {
  if (/^(gh|₵|ghana|cedi)/.test(token)) return 'GHS';
  if (/^(us|\$|dollar)/.test(token)) return 'USD';
  if (/^(ngn|₦|naira)/.test(token)) return 'NGN';
  if (/^(gbp|£|pound)/.test(token)) return 'GBP';
  return 'EUR';
}

const toNumber = (s: string) => Number.parseFloat(s.replace(/,/g, ''));

export function findMoney(n: NormalizedText): Array<Located<ExtractedMoney>> {
  const out: Array<Located<ExtractedMoney>> = [];
  const add = (ns: number, ne: number, amount: number, token: string) => {
    if (out.some((o) => overlaps(ns, ne, o.ns, o.ne))) return;
    out.push({ item: { ...toTextSpan(n, ns, ne), amount, currency: currencyOf(token) }, ns, ne });
  };

  for (const m of n.text.matchAll(PREFIXED)) {
    let amount = toNumber(m[2] ?? '');
    const mult = m[3]?.trim();
    if (mult === 'k') amount *= 1_000;
    else if (mult === 'million') amount *= 1_000_000;
    add(m.index, m.index + m[0].length, amount, m[1] ?? '');
  }
  for (const m of n.text.matchAll(SUFFIXED)) {
    add(m.index, m.index + m[0].length, toNumber(m[1] ?? ''), m[2] ?? '');
  }
  return out.sort((a, b) => a.ns - b.ns);
}

// ---------------------------------------------------------------------------

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  'twenty four': 24,
  'twenty-four': 24,
  'forty eight': 48,
  'forty-eight': 48,
  'seventy two': 72,
  'seventy-two': 72,
};
export const NUMBER_WORD_PATTERN = Object.keys(NUMBER_WORDS)
  .sort((a, b) => b.length - a.length)
  .join('|');

export function parseCount(token: string): number {
  return /^\d+$/.test(token) ? Number.parseInt(token, 10) : (NUMBER_WORDS[token] ?? Number.NaN);
}

const UNIT_SECONDS: Record<string, number> = {
  second: 1,
  minute: 60,
  min: 60,
  hour: 3600,
  hr: 3600,
  day: 86_400,
  week: 604_800,
  month: 2_592_000,
};
export function unitSeconds(unit: string): number {
  return UNIT_SECONDS[unit.replace(/s$/, '')] ?? Number.NaN;
}

const PERCENT = /(?<![\w.])(\d+(?:\.\d+)?)\s?(?:%|percent\b|per cent\b)/g;
const PERIOD =
  /\b(daily|every day|each day|per day|a day|weekly|every week|each week|per week|a week|monthly|every month|each month|per month|a month|yearly|annually|per year|a year|per annum)\b/;
const TIMEFRAME = new RegExp(
  String.raw`\b(?:in|within|after|over)\s+(?:the\s+(?:next|first)\s+)?(\d+|${NUMBER_WORD_PATTERN})\s*(hours?|days?|weeks?|months?)\b`,
);

function periodFrom(word: string): ExtractedPercentage['period'] {
  if (/day|daily/.test(word)) return 'day';
  if (/week/.test(word)) return 'week';
  if (/month/.test(word)) return 'month';
  return 'year';
}

export function findPercentages(n: NormalizedText): Array<Located<ExtractedPercentage>> {
  const out: Array<Located<ExtractedPercentage>> = [];
  for (const m of n.text.matchAll(PERCENT)) {
    const ns = m.index;
    const ne = ns + m[0].length;
    const after = n.text.slice(ne, ne + 45).split(/[.!?](?:\s|$)|\n/, 1)[0] ?? '';
    // Preceding context ("Monthly 2%") must not reach back into an earlier sentence.
    const before =
      n.text
        .slice(Math.max(0, ns - 14), ns)
        .split(/[.!?](?:\s|$)|\n/)
        .pop() ?? '';

    const item: ExtractedPercentage = {
      ...toTextSpan(n, ns, ne),
      value: Number.parseFloat(m[1] ?? ''),
    };
    const p = PERIOD.exec(after) ?? PERIOD.exec(before);
    if (p?.[1]) item.period = periodFrom(p[1]);
    const t = TIMEFRAME.exec(after);
    if (t?.[1] && t[2]) {
      const count = parseCount(t[1]);
      if (!Number.isNaN(count)) item.timeframeDays = (count * unitSeconds(t[2])) / 86_400;
    }
    out.push({ item, ns, ne });
  }
  return out;
}

/** Roughly how much a percentage promises per month; undefined when it has no time basis. */
export function monthlyEquivalent(p: ExtractedPercentage): number | undefined {
  if (p.period === 'day') return p.value * 30;
  if (p.period === 'week') return p.value * 4;
  if (p.period === 'month') return p.value;
  if (p.period === 'year') return p.value / 12;
  if (p.timeframeDays && p.timeframeDays > 0) return (p.value * 30) / p.timeframeDays;
  return undefined;
}
