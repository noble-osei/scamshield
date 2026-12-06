import type { AssessmentCategory } from '@scamshield/core';

/**
 * Optional answers for job and investment checks (spec _root/0003, AC-9). The shapes mirror
 * `Guided` in @scamshield/core (packages/core/src/schemas/guided.ts, PR #79); swap these types for
 * the core export once it is on main. Limits match the schema's `max()` values.
 */
export type Channel =
  'whatsapp' | 'sms' | 'call' | 'email' | 'social' | 'website' | 'in-person' | 'other';
export type YesNo = 'yes' | 'no' | 'unsure';

export type JobAnswers = {
  contactChannel?: Channel;
  askedToPay?: YesNo;
  payAmount?: string;
  organisation?: string;
  promise?: string;
};
export type InvestmentAnswers = {
  contactChannel?: Channel;
  deposit?: string;
  promisedReturn?: string;
  organisation?: string;
  recruitBonus?: YesNo;
};
export type GuidedPayload =
  ({ kind: 'job' } & JobAnswers) | ({ kind: 'investment' } & InvestmentAnswers);

/** What the form keeps per category: switching category keeps both until submit. */
export type GuidedState = { job: JobAnswers; investment: InvestmentAnswers };
export const EMPTY_GUIDED: GuidedState = { job: {}, investment: {} };

export const GUIDED_CATEGORIES = ['job', 'investment'] as const;
export function isGuidedCategory(c: AssessmentCategory | null): c is 'job' | 'investment' {
  return c === 'job' || c === 'investment';
}

export const CHANNELS: ReadonlyArray<{ value: Channel; label: string }> = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'sms', label: 'Text message' },
  { value: 'call', label: 'Phone call' },
  { value: 'email', label: 'Email' },
  { value: 'social', label: 'Social media' },
  { value: 'website', label: 'A website' },
  { value: 'in-person', label: 'In person' },
  { value: 'other', label: 'Something else' },
];
export const YES_NO: ReadonlyArray<{ value: YesNo; label: string }> = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unsure', label: 'Not sure' },
];

export const MAX = {
  payAmount: 40,
  deposit: 40,
  organisation: 100,
  promise: 200,
  promisedReturn: 100,
};

export const GUIDED_COPY = {
  job: {
    title: 'About this job offer',
    hint: 'Optional. A few answers help us check the offer. Skip any you like.',
    contactChannel: 'How did they contact you?',
    askedToPay: 'Did they ask you to pay anything?',
    payAmount: 'How much?',
    payAmountPlaceholder: 'For example GH₵350',
    organisation: 'Who says they are hiring?',
    organisationPlaceholder: 'Company or organisation name',
    promise: 'What job or pay did they promise?',
    promisePlaceholder: 'For example, driver, GH₵3,000 a month',
  },
  investment: {
    title: 'About this investment offer',
    hint: 'Optional. A few answers help us check the offer. Skip any you like.',
    contactChannel: 'How did they contact you?',
    deposit: 'How much do they want you to put in?',
    depositPlaceholder: 'For example GH₵500',
    promisedReturn: 'What return did they promise?',
    promisedReturnPlaceholder: 'For example 40% monthly',
    organisation: 'Who is running it?',
    organisationPlaceholder: 'Scheme or company name',
    recruitBonus: 'Do you get a bonus for bringing in other people?',
  },
} as const;

function clean<T extends Record<string, string | undefined>>(answers: T): Partial<T> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(answers)) {
    const t = typeof v === 'string' ? v.trim() : '';
    if (t) out[k] = t;
  }
  return out as Partial<T>;
}

/**
 * The `guided` object to send: only the selected category's answers, trimmed, with empty ones
 * dropped. Returns `undefined` when there is nothing to send (an empty `{}` isn't sent either).
 */
export function buildGuided(
  category: AssessmentCategory | null | undefined,
  state: GuidedState,
): GuidedPayload | undefined {
  if (category === 'job') {
    const a = clean(state.job);
    // A fee amount means nothing once the answer is no or not sure, so it isn't sent.
    if (a.askedToPay !== 'yes') delete a.payAmount;
    return Object.keys(a).length ? { kind: 'job', ...a } : undefined;
  }
  if (category === 'investment') {
    const a = clean(state.investment);
    return Object.keys(a).length ? { kind: 'investment', ...a } : undefined;
  }
  return undefined;
}
