import type { Feature } from '../features';
import type { ExtractedDeadline, ExtractedOrg, ExtractedPercentage, FeatureHit } from '../types';
import {
  sentenceEnd,
  splitSentences,
  toTextSpan,
  type Located,
  type NormalizedText,
} from './normalize';
import { NUMBER_WORD_PATTERN, monthlyEquivalent, parseCount, unitSeconds } from './numbers';

/** Catalog guidance (guaranteed-high-returns llmHint): roughly more than 5% a month. */
export const HIGH_RETURN_MONTHLY_PERCENT = 5;
/** A return promised within this many days counts as a short timeframe. */
export const SHORT_TIMEFRAME_DAYS = 30;

const NEGATION =
  /\b(?:do not|don'?t|dont|never|not|no need to|won'?t|cannot|can'?t|without|avoid)\s+(?:\w+\s+){0,2}$/;

// "Do not forget to send your OTP" negates the forgetting, not the request.
const REMINDER = /\b(?:forget|fail|hesitate|neglect)\s+to\s+$/;

function negated(n: NormalizedText, index: number): boolean {
  const context = n.text.slice(Math.max(0, index - 24), index);
  return !REMINDER.test(context) && NEGATION.test(context);
}

const hit = (n: NormalizedText, feature: Feature, s: number, e: number): FeatureHit => ({
  feature,
  ...toTextSpan(n, s, e),
});

// --- payment_request -------------------------------------------------------

const PAY_VERB =
  /\b(?:pay|send|deposit|transfer|recharge|remit|reload|settle|purchase|buy|top up)\b/g;
const PAY_OBJECT =
  /(?:gh[₵¢]|ghs|ghc|us\$|usd|ngn|gbp|eur|₵|\$|₦|£|€)\s?\d|\d\s?(?:ghana cedis?|cedis?|ghs|dollars?|usd)\b|\bfees?\b|\bpayment\b|\bgift ?cards?\b|\bbitcoin\b|\bbtc\b|\beth\b|\busdt\b|\bcrypto\b|\bmomo\b|\bmobile money\b|\bwestern union\b|\bthis number\b|\bback\b/;
const MINIMUM =
  /\b(?:minimum|min\.?)\s+(?:deposit\s+|investment\s+|stake\s+|top[- ]up\s+)?(?:gh[₵¢]|ghs|ghc|us\$|usd|\$|₵|₦|£|€)\s?\d/g;

function paymentRequest(
  n: NormalizedText,
  sentences: ReturnType<typeof splitSentences>,
): FeatureHit[] {
  const out: FeatureHit[] = [];
  for (const m of n.text.matchAll(PAY_VERB)) {
    if (negated(n, m.index)) continue;
    const verbEnd = m.index + m[0].length;
    const limit = Math.min(sentenceEnd(sentences, m.index), verbEnd + 70);
    const window = n.text.slice(verbEnd, limit);
    const obj = PAY_OBJECT.exec(window);
    if (!obj) continue;
    out.push(hit(n, 'payment_request', m.index, verbEnd + obj.index + obj[0].length));
  }
  for (const m of n.text.matchAll(MINIMUM)) {
    out.push(hit(n, 'payment_request', m.index, m.index + m[0].length));
  }
  return out;
}

// --- requests_secret_code --------------------------------------------------

const SECRET_VERB =
  /\b(?:send|share|give|provide|forward|reply with|respond with|reply me with|enter|tell|confirm|submit|read out|type|dictate|text me|whatsapp me)\b/g;
const SECRET_WORD = /\b(?:otps?|pins?|passwords?|passcodes?|codes?|cvv)\b/;
const SECRET_PRONOUN = /^\s+(?:it|them|that|the code)\b/;

function secretCode(n: NormalizedText, sentences: ReturnType<typeof splitSentences>): FeatureHit[] {
  const out: FeatureHit[] = [];
  for (const m of n.text.matchAll(SECRET_VERB)) {
    if (negated(n, m.index)) continue;
    const verbEnd = m.index + m[0].length;
    const limit = Math.min(sentenceEnd(sentences, m.index), verbEnd + 40);
    const after = n.text.slice(verbEnd, limit);
    const direct = SECRET_WORD.exec(after);
    if (direct) {
      out.push(hit(n, 'requests_secret_code', m.index, verbEnd + direct.index + direct[0].length));
      continue;
    }
    // "I sent you a code by mistake ... please forward it to me"
    if (SECRET_PRONOUN.test(n.text.slice(verbEnd, verbEnd + 12))) {
      const before = n.text.slice(Math.max(0, m.index - 80), m.index);
      const w = [...before.matchAll(new RegExp(SECRET_WORD.source, 'g'))].pop();
      if (w) {
        const wStart = Math.max(0, m.index - 80) + w.index;
        out.push(hit(n, 'requests_secret_code', wStart, verbEnd + 3));
      }
    }
  }
  return out;
}

// --- job_context -----------------------------------------------------------

const JOB_WORDS =
  /\b(?:jobs?|vacanc(?:y|ies)|recruit(?:ment|ing|ers?)?|hiring|hire[ds]?|interviews?|shortlist(?:ed)?|salary|salaries|careers?|intern(?:ship)?s?|trainee|candidates?|applicants?|employ(?:ment|ers?|ees?)?|work from home|cv|resume|onboarding|enlistment|data entry|hr|staff|apply|application)\b/g;

function jobContext(n: NormalizedText): FeatureHit[] {
  return [...n.text.matchAll(JOB_WORDS)].map((m) =>
    hit(n, 'job_context', m.index, m.index + m[0].length),
  );
}

// --- claims_institution ----------------------------------------------------

const INSTITUTION_WORDS =
  /\b(?:bank|police|tax|revenue|customs|immigration|government|ministry|court|army|military|armed forces|cyber ?crime|customer care|customer service|support|helpdesk|help desk|security|fraud|compliance|authority|commission|recruitment|payroll|telecom|mobile money|official)\b/;
// Sender labels are short, so a looser match is safe: it catches "SecureBank:" and "GRA NOTICE:".
const INSTITUTION_LABEL =
  /bank|police|revenue|customs|immigration|government|ministry|court|cyber ?crime|support|helpdesk|security|fraud|compliance|authority|commission|telecom|mobile ?money|\bgra\b/;
const INTRO =
  /\b(?:this is|we are|i am|i'm|calling from|message from|writing from|on behalf of)\b/g;
const RANK =
  /\b(?:officer|capt\.?|captain|inspector|superintendent|commissioner|sergeant)\s+[a-z]{3,}/g;

function claimsInstitution(
  n: NormalizedText,
  orgs: ExtractedOrg[],
  brandRes: ReadonlyArray<{ brand: string; re: RegExp }>,
  sentences: ReturnType<typeof splitSentences>,
): FeatureHit[] {
  const out: FeatureHit[] = [];
  const mentionsInstitution = (s: string) =>
    INSTITUTION_WORDS.test(s) || brandRes.some(({ re }) => new RegExp(re.source).test(s));

  // 1. Sender label naming an institution or brand.
  const sender = orgs.find((o) => o.kind === 'sender');
  if (
    sender &&
    (INSTITUTION_LABEL.test(sender.text.toLowerCase()) ||
      mentionsInstitution(sender.text.toLowerCase()))
  ) {
    out.push({ feature: 'claims_institution', ...sender });
  }
  // 2. "This is <institution>…" style self-introductions.
  for (const m of n.text.matchAll(INTRO)) {
    const end = m.index + m[0].length;
    const limit = Math.min(sentenceEnd(sentences, m.index), end + 50);
    const window = n.text.slice(end, limit);
    if (mentionsInstitution(window)) out.push(hit(n, 'claims_institution', m.index, limit));
  }
  // 3. Officer/Capt./Inspector <Name>.
  for (const m of n.text.matchAll(RANK)) {
    out.push(hit(n, 'claims_institution', m.index, m.index + m[0].length));
  }
  return out;
}

// --- deadline / short_timeframe / high_return_percentage -------------------

const RETURN_WORDS =
  /\b(?:double|doubled|triple|returns?|profits?|payouts?|earn(?:ings)?|roi|interest)\b/;
const DURATION = new RegExp(
  String.raw`\b(?:in|within|after|over|every|for)\s+(?:the\s+(?:next|first)\s+)?(\d+|${NUMBER_WORD_PATTERN})[\s-]*(hours?|days?|weeks?)\b`,
  'g',
);

function shortTimeframe(
  n: NormalizedText,
  sentences: ReturnType<typeof splitSentences>,
): FeatureHit[] {
  const out: FeatureHit[] = [];
  for (const m of n.text.matchAll(DURATION)) {
    const days = (parseCount(m[1] ?? '') * unitSeconds(m[2] ?? '')) / 86_400;
    if (Number.isNaN(days) || days > SHORT_TIMEFRAME_DAYS) continue;
    const sent = sentences.find((x) => m.index >= x.s && m.index < x.e);
    const text = sent ? n.text.slice(sent.s, sent.e) : '';
    if (/%|percent/.test(text) || RETURN_WORDS.test(text)) {
      out.push(hit(n, 'short_timeframe', m.index, m.index + m[0].length));
    }
  }
  return out;
}

function highReturn(
  percentages: Array<Located<ExtractedPercentage>>,
  n: NormalizedText,
): FeatureHit[] {
  const out: FeatureHit[] = [];
  for (const { item, ns, ne } of percentages) {
    const monthly = monthlyEquivalent(item);
    if (monthly !== undefined && monthly > HIGH_RETURN_MONTHLY_PERCENT) {
      out.push(hit(n, 'high_return_percentage', ns, ne));
    }
  }
  return out;
}

export interface SignalInput {
  n: NormalizedText;
  orgs: ExtractedOrg[];
  brandRes: ReadonlyArray<{ brand: string; re: RegExp }>;
  percentages: Array<Located<ExtractedPercentage>>;
  deadlines: ExtractedDeadline[];
}

/** Features derivable from text alone (URL-intel features are set elsewhere). */
export function deriveFeatureHits(input: SignalInput): FeatureHit[] {
  const { n, orgs, brandRes, percentages, deadlines } = input;
  const sentences = splitSentences(n);
  return [
    ...deadlines.map((d): FeatureHit => ({
      feature: 'deadline',
      start: d.start,
      end: d.end,
      text: d.text,
    })),
    ...shortTimeframe(n, sentences),
    ...highReturn(percentages, n),
    ...paymentRequest(n, sentences),
    ...jobContext(n),
    ...claimsInstitution(n, orgs, brandRes, sentences),
    ...secretCode(n, sentences),
  ].sort((a, b) => a.start - b.start);
}
