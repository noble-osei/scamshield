/** A fixed-rate or very high return is flagged at this many percent per month (spec _root/0003 AC-5d). */
export const HIGH_MONTHLY_RETURN_PERCENT = 10;

const PERCENT = /(\d+(?:\.\d+)?)\s?(?:%|percent\b|per cent\b)/giu;
const PERIOD =
  /\b(daily|every day|each day|per day|a day|weekly|every week|each week|per week|a week|monthly|every month|each month|per month|a month|yearly|annually|annual|per year|a year|per annum)(?![\p{L}])/iu;

const BEFORE_PERIOD = /\b(daily|weekly|monthly|yearly|annually|annual)[ \t:]*$/iu;

/** Multiplier from the stated period to a month. No stated period counts as monthly. */
function perMonth(period: string | undefined): number {
  if (!period) return 1;
  const p = period.toLowerCase();
  if (/day|daily/.test(p)) return 30;
  if (/week/.test(p)) return 4;
  if (/month/.test(p)) return 1;
  return 1 / 12; // yearly, annually, annual, per year, a year, per annum, p.a.
}

/**
 * The highest promised rate in the text, as percent per month, or undefined when it has no
 * percentage. Every percentage counts and the highest wins, so a fee percentage before the return
 * ("5% fee, then 40% monthly") can't hide it. Decimals count (`10.5%`).
 */
export function maxMonthlyPercent(raw: string): number | undefined {
  // "p.a." (or "pa") means per annum; the dots would be cut when the words after a percentage are split into sentences.
  const text = raw.replace(/\bp\.?a\b\.?/giu, 'per annum');
  const matches = [...text.matchAll(PERCENT)];
  let best: number | undefined;
  matches.forEach((m, i) => {
    const end = m.index + m[0].length;
    const next = matches[i + 1]?.index ?? text.length;
    // The words after the percentage up to the next one say its period; "Annual 12%" puts it before.
    // A period word that prefixes the next percentage ("Annual 12%, monthly 2%") is not this one's;
    // a line break ends the idea, so "2% daily\n0% fee" keeps "daily" for the first rate.
    let gap = text.slice(end, next);
    if (next < text.length) gap = gap.replace(BEFORE_PERIOD, '');
    const after = gap.slice(0, 45).split(/[.;\n]/, 1)[0] ?? '';
    // A period word right before the percentage ("Annual 12%"); words further back belong to the previous one.
    const before = BEFORE_PERIOD.exec(text.slice(Math.max(0, m.index - 14), m.index))?.[1];
    const period = PERIOD.exec(after)?.[1] ?? before;
    const monthly = Number.parseFloat(m[1] ?? '') * perMonth(period);
    if (best === undefined || monthly > best) best = monthly;
  });
  return best;
}

const GUARANTEE = /\bguarantee(?:d|s)?\b/giu;
const NEGATIONS = new Set(['not', 'no', 'never', "isn't", 'without']);

/**
 * "guaranteed" counts on its own, unless a negation (not, no, never, isn't, without) is among the 3
 * words before it ("not guaranteed", "no guaranteed returns").
 */
export function mentionsGuarantee(text: string): boolean {
  for (const m of text.matchAll(GUARANTEE)) {
    const words = (
      text
        .slice(0, m.index)
        .replaceAll('’', "'")
        .toLowerCase()
        .match(/[\p{L}']+/gu) ?? []
    ).slice(-3);
    if (!words.some((w) => NEGATIONS.has(w))) return true;
  }
  return false;
}

/** A promised return that is fixed or very high: 10% or more a month, or "guaranteed". */
export function isHighReturn(promisedReturn: string): boolean {
  const monthly = maxMonthlyPercent(promisedReturn);
  return (
    (monthly !== undefined && monthly >= HIGH_MONTHLY_RETURN_PERCENT) ||
    mentionsGuarantee(promisedReturn)
  );
}
