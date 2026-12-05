import { z } from 'zod';

/** Risk levels are only low | suspicious | high. The product never says "safe". */
export const RiskLevelSchema = z.enum(['low', 'suspicious', 'high']);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const ConfidenceSchema = z.enum(['low', 'medium', 'high']);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const SeveritySchema = z.enum(['critical', 'high', 'medium', 'low']);
export type Severity = z.infer<typeof SeveritySchema>;

export const InputTypeSchema = z.enum(['text', 'url', 'image', 'mixed']);
export type InputType = z.infer<typeof InputTypeSchema>;

/** Assessment.category (docs/project.md §7.2). */
export const AssessmentCategorySchema = z.enum(['message', 'link', 'job', 'investment', 'other']);
export type AssessmentCategory = z.infer<typeof AssessmentCategorySchema>;

/** Indicator categories used by the shipped catalog (docs/project.md §7.3). */
export const INDICATOR_CATEGORIES = [
  'bait',
  'channel',
  'credentials',
  'extortion',
  'identity',
  'impersonation',
  'investment',
  'job',
  'link-reputation',
  'payment',
  'pressure',
  'style',
] as const;
export const IndicatorCategorySchema = z.enum(INDICATOR_CATEGORIES);
export type IndicatorCategory = z.infer<typeof IndicatorCategorySchema>;

/** `appliesTo` has its own enum: the assessment category, or `image` for image input. */
export const AppliesToSchema = z.enum(['message', 'link', 'image', 'job', 'investment', 'other']);
export type AppliesTo = z.infer<typeof AppliesToSchema>;

/** 'global' or an ISO-3166 alpha-2 code in lowercase, e.g. 'gh'. */
export const RegionCodeSchema = z
  .string()
  .regex(/^[a-z]{2}$/, 'expected a lowercase ISO-3166 alpha-2 code');
export const RegionSchema = z.union([z.literal('global'), RegionCodeSchema]);

/** Region-specific content must carry an https source URL. */
export const HttpsUrlSchema = z.url({ protocol: /^https$/ });

export const SourceTypeSchema = z.enum(['official', 'news', 'state-news']);
export type SourceType = z.infer<typeof SourceTypeSchema>;

export const ChannelTypeSchema = z.enum(['phone', 'sms', 'whatsapp', 'email', 'web', 'ussd']);

export const ChannelSchema = z
  .strictObject({
    type: ChannelTypeSchema,
    value: z.string().min(1),
  })
  .superRefine((ch, ctx) => {
    const bad = (message: string) => ctx.addIssue({ code: 'custom', path: ['value'], message });
    switch (ch.type) {
      case 'phone':
      case 'sms':
        if (!/^\+?\d{2,15}$/.test(ch.value)) bad('expected digits, optionally starting with +');
        break;
      case 'whatsapp':
        if (!/^\+\d{8,15}$/.test(ch.value)) bad('expected an international number like +233...');
        break;
      case 'email':
        if (!z.email().safeParse(ch.value).success) bad('expected an email address');
        break;
      case 'web':
        if (!HttpsUrlSchema.safeParse(ch.value).success) bad('expected an https URL');
        break;
      case 'ussd':
        break;
    }
  });
export type Channel = z.infer<typeof ChannelSchema>;
