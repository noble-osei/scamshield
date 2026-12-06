import { z } from 'zod';
import {
  AssessmentCategorySchema,
  ChannelSchema,
  ConfidenceSchema,
  HttpsUrlSchema,
  InputTypeSchema,
  RegionSchema,
  RiskLevelSchema,
  SeveritySchema,
  SourceTypeSchema,
} from './common';

/** A normalized 0..1 coordinate. */
const Unit = z.number().min(0).max(1);

export const TextEvidenceSchema = z
  .strictObject({
    kind: z.literal('text'),
    quote: z.string().min(1),
    start: z.number().int().min(0),
    end: z.number().int().min(0),
  })
  .refine((e) => e.end >= e.start, { path: ['end'], message: 'end must be >= start' });

export const ImageEvidenceSchema = z.strictObject({
  kind: z.literal('image'),
  description: z.string().min(1),
  /** Normalized 0..1 box. */
  box: z.tuple([Unit, Unit, Unit, Unit]).optional(),
});

export const UrlEvidenceSchema = z.strictObject({
  kind: z.literal('url'),
  url: z.string().min(1),
  part: z.enum(['domain', 'path', 'redirect', 'reputation']),
  detail: z.string().min(1),
});

export const EvidenceSchema = z.discriminatedUnion('kind', [
  TextEvidenceSchema,
  ImageEvidenceSchema,
  UrlEvidenceSchema,
]);
export type Evidence = z.infer<typeof EvidenceSchema>;

/** A catalog id (lowercase slug) or `ai:<slug>` for AI-only flags. */
const IndicatorIdSchema = z
  .string()
  .regex(/^(?:ai:)?[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a catalog id or ai:<slug>');

export const FlagSchema = z.strictObject({
  indicatorId: IndicatorIdSchema,
  title: z.string().min(1),
  why: z.string().min(1),
  severity: SeveritySchema,
  source: z.enum(['rule', 'ai', 'url-intel', 'official-list']),
  /** AGENTS.md: every flag shown to a user must have at least one piece of evidence. */
  evidence: z.array(EvidenceSchema).min(1),
});
export type Flag = z.infer<typeof FlagSchema>;

export const ClaimSchema = z.strictObject({
  text: z.string().min(1),
  status: z.enum(['verified', 'unverifiable', 'suspicious']),
  note: z.string(),
  sourceUrl: z.url().optional(),
});
export type Claim = z.infer<typeof ClaimSchema>;

/**
 * What a claim is about (spec _root/0003). Internal: used to dedupe the AI's claims against the
 * deterministic ones and by the eval; it is not part of the Assessment.
 */
export const CLAIM_KINDS = [
  'official-list',
  'organisation',
  'pay-to-work',
  'returns',
  'other',
] as const;
export const ClaimKindSchema = z.enum(CLAIM_KINDS);
export type ClaimKind = z.infer<typeof ClaimKindSchema>;

/** Google's threat types for a Safe Browsing match (Lookup API v4), in the order we word them. */
export const SafeBrowsingThreatSchema = z.enum([
  'SOCIAL_ENGINEERING',
  'MALWARE',
  'UNWANTED_SOFTWARE',
  'POTENTIALLY_HARMFUL_APPLICATION',
]);
export type SafeBrowsingThreat = z.infer<typeof SafeBrowsingThreatSchema>;

export const LinkInfoSchema = z.strictObject({
  input: z.string().min(1),
  finalUrl: z.string().min(1).optional(),
  hops: z.number().int().min(0),
  domain: z.string().min(1),
  domainAgeDays: z.number().int().min(0).optional(),
  lookalikeOf: z.string().min(1).optional(),
  shortener: z.boolean(),
  safeBrowsing: z.enum(['flagged', 'not-flagged', 'unavailable']),
  /** Only on a flagged link: Google's threat type, which decides the warning wording. */
  safeBrowsingThreat: SafeBrowsingThreatSchema.optional(),
  /** Only on a flagged link: when Google's cached answer ends. The warning must not show after it. */
  safeBrowsingExpiresAt: z.iso.datetime({ offset: true }).optional(),
});
export type LinkInfo = z.infer<typeof LinkInfoSchema>;

export const AssessmentRecommendationSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  body: z.string().min(1),
  urgency: z.enum(['now', 'soon', 'info']),
});
export type AssessmentRecommendation = z.infer<typeof AssessmentRecommendationSchema>;

/**
 * Reporting channel as it appears in an Assessment (docs/project.md §7.2).
 * `for` and `extraSources` are catalog-only and are not part of this shape.
 * Non-official entries are shown as "Reported by <source>", never as an official instruction.
 */
export const ReportToSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  channels: z.array(ChannelSchema).min(1),
  sourceUrl: HttpsUrlSchema,
  sourceType: SourceTypeSchema,
  tip: z.string().min(1).optional(),
  note: z.string().min(1).optional(),
});
export type ReportTo = z.infer<typeof ReportToSchema>;

export const EngineInfoSchema = z.strictObject({
  version: z.string().min(1),
  model: z.string().min(1).optional(),
  rulesVersion: z.string().min(1),
  latencyMs: z.number().min(0),
  degraded: z.boolean(),
});
export type EngineInfo = z.infer<typeof EngineInfoSchema>;

export const AssessmentSchema = z.strictObject({
  id: z.uuid(),
  createdAt: z.iso.datetime({ offset: true }),
  inputType: InputTypeSchema,
  category: AssessmentCategorySchema.optional(),
  region: RegionSchema,
  risk: RiskLevelSchema,
  confidence: ConfidenceSchema,
  summary: z.string().min(1),
  flags: z.array(FlagSchema),
  claims: z.array(ClaimSchema).optional(),
  unverified: z.array(z.string()),
  links: z.array(LinkInfoSchema),
  recommendations: z.array(AssessmentRecommendationSchema),
  reportTo: z.array(ReportToSchema),
  engine: EngineInfoSchema,
});
export type Assessment = z.infer<typeof AssessmentSchema>;
