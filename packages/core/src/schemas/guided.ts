import { z } from 'zod';

/** How the person was contacted (spec _root/0003). */
export const ContactChannelSchema = z.enum([
  'whatsapp',
  'sms',
  'call',
  'email',
  'social',
  'website',
  'in-person',
  'other',
]);
const YesNo = z.enum(['yes', 'no', 'unsure']);

/**
 * Optional answers to a few questions about a job offer. Every field is optional, but the object
 * must carry `kind`: the route drops an empty `{}` before parsing. Answers are the person's own
 * account, never message content: no highlights, no quote checks, never logged.
 */
export const JobGuidedSchema = z.strictObject({
  kind: z.literal('job'),
  contactChannel: ContactChannelSchema.optional(),
  askedToPay: YesNo.optional(),
  payAmount: z.string().trim().max(40).optional(),
  organisation: z.string().trim().max(100).optional(),
  /** What job or pay they promise. */
  promise: z.string().trim().max(200).optional(),
});

export const InvestmentGuidedSchema = z.strictObject({
  kind: z.literal('investment'),
  contactChannel: ContactChannelSchema.optional(),
  deposit: z.string().trim().max(40).optional(),
  /** Free text, e.g. "40% monthly". */
  promisedReturn: z.string().trim().max(100).optional(),
  organisation: z.string().trim().max(100).optional(),
  recruitBonus: YesNo.optional(),
});

export const GuidedSchema = z.discriminatedUnion('kind', [JobGuidedSchema, InvestmentGuidedSchema]);
export type Guided = z.infer<typeof GuidedSchema>;
export type JobGuided = z.infer<typeof JobGuidedSchema>;
export type InvestmentGuided = z.infer<typeof InvestmentGuidedSchema>;
