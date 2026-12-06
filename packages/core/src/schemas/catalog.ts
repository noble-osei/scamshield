import { z } from 'zod';
import { FEATURES } from '../features';
import {
  AppliesToSchema,
  AssessmentCategorySchema,
  ChannelSchema,
  HttpsUrlSchema,
  INDICATOR_CATEGORIES,
  IndicatorCategorySchema,
  RegionCodeSchema,
  SeveritySchema,
  SourceTypeSchema,
} from './common';

const Semver = z.string().regex(/^\d+\.\d+\.\d+$/, 'expected x.y.z');
const Slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a lowercase slug');
const Domain = z
  .string()
  .regex(/^(?=.{1,253}$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/, 'expected a lowercase domain name');

export const FeatureSchema = z.enum(FEATURES);

export const SignalsSchema = z.strictObject({
  keywords: z.array(z.string().min(1)),
  features: z.array(FeatureSchema),
});

const indicatorShape = {
  id: Slug,
  name: z.string().min(1),
  category: IndicatorCategorySchema,
  severity: SeveritySchema,
  weight: z.number().int().positive(),
  why: z.string().min(1),
  appliesTo: z.array(AppliesToSchema).min(1),
  /** Both may be empty: some indicators are AI-only. */
  signals: SignalsSchema,
  /** May be an empty string. */
  llmHint: z.string(),
  /**
   * Ids of core recommendations OR region `reportTo` entries. Both id spaces are valid
   * (docs/project.md §7.3). Resolution is checked by `checkCatalogIntegrity`.
   */
  recommendations: z.array(Slug),
  /** Shown only on warnings sourced from Google (e.g. "Advisory provided by Google"). */
  attribution: z.string().min(1).optional(),
  sourceType: SourceTypeSchema.default('official'),
};

/** Core indicators may omit `sourceUrl`. */
export const CoreIndicatorSchema = z.strictObject({
  ...indicatorShape,
  sourceUrl: HttpsUrlSchema.optional(),
});
export type CoreIndicator = z.infer<typeof CoreIndicatorSchema>;

/**
 * Region indicators must carry an https `sourceUrl`.
 * `supersedes` lists CORE indicator ids this one replaces when both hit, so a single scam pattern
 * is not counted twice (docs/specs/p1-engine.md §3). Integrity checks that the ids exist in core
 * and that this indicator's severity is at least as high as each superseded one.
 */
export const RegionIndicatorSchema = z.strictObject({
  ...indicatorShape,
  sourceUrl: HttpsUrlSchema,
  supersedes: z.array(Slug).min(1).optional(),
});
export type RegionIndicator = z.infer<typeof RegionIndicatorSchema>;

export const CatalogRecommendationSchema = z.strictObject({
  id: Slug,
  title: z.string().min(1),
  body: z.string().min(1),
  urgency: z.enum(['now', 'soon', 'info']),
});
export type CatalogRecommendation = z.infer<typeof CatalogRecommendationSchema>;

export const BrandSchema = z.strictObject({
  name: z.string().min(1),
  domains: z.array(Domain).min(1),
});
export type Brand = z.infer<typeof BrandSchema>;

export const ScoringSchema = z
  .strictObject({
    weights: z.strictObject({
      critical: z.number().int().positive(),
      high: z.number().int().positive(),
      medium: z.number().int().positive(),
      low: z.number().int().positive(),
    }),
    thresholds: z.strictObject({
      high: z.number().positive(),
      suspicious: z.number().positive(),
    }),
    /** Human-readable summary of the scoring rules (not executed). */
    rules: z.array(z.string().min(1)),
  })
  .refine((s) => s.thresholds.high > s.thresholds.suspicious, {
    path: ['thresholds'],
    message: 'thresholds.high must be greater than thresholds.suspicious',
  });
export type Scoring = z.infer<typeof ScoringSchema>;

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const v of values) (seen.has(v) ? dup : seen).add(v);
  return [...dup];
}

export const CoreCatalogSchema = z
  .strictObject({
    version: Semver,
    scoring: ScoringSchema,
    indicators: z.array(CoreIndicatorSchema).min(1),
    recommendations: z.array(CatalogRecommendationSchema).min(1),
    brands: z.array(BrandSchema),
    shorteners: z.array(Domain),
  })
  .superRefine((cat, ctx) => {
    const add = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });

    for (const id of duplicates(cat.indicators.map((i) => i.id))) {
      add(['indicators'], `duplicate indicator id: ${id}`);
    }
    for (const id of duplicates(cat.recommendations.map((r) => r.id))) {
      add(['recommendations'], `duplicate recommendation id: ${id}`);
    }
    for (const d of duplicates(cat.shorteners)) add(['shorteners'], `duplicate shortener: ${d}`);

    const recIds = new Set(cat.recommendations.map((r) => r.id));
    cat.indicators.forEach((ind, i) => {
      if (ind.weight !== cat.scoring.weights[ind.severity]) {
        add(
          ['indicators', i, 'weight'],
          `${ind.id}: weight ${ind.weight} does not match scoring.weights.${ind.severity} (${cat.scoring.weights[ind.severity]})`,
        );
      }
      ind.recommendations.forEach((r, j) => {
        if (!recIds.has(r)) {
          add(
            ['indicators', i, 'recommendations', j],
            `${ind.id}: unknown recommendation id "${r}"`,
          );
        }
      });
    });
  });
export type CoreCatalog = z.infer<typeof CoreCatalogSchema>;

export const OfficialListEntrySchema = z.strictObject({
  name: z.string().min(1),
  aliases: z.array(z.string().min(1)).min(1).optional(),
  sourceUrl: HttpsUrlSchema,
  sourceType: SourceTypeSchema.default('official'),
});
export type OfficialListEntry = z.infer<typeof OfficialListEntrySchema>;

export const OfficialListNoticeSchema = z.strictObject({
  no: z.string().min(1),
  date: z.iso.date(),
  url: HttpsUrlSchema,
});

export const OfficialListSchema = z.strictObject({
  id: Slug,
  issuer: z.string().min(1),
  /** How the matcher may use this list. Only one rule exists today. */
  matchRule: z.enum(['investment-context-only']),
  /**
   * Severity of the flag a match raises (weights come from core `scoring`). `critical` forces
   * `high`. Defaults to `high`, which does not force it (docs/specs/p1-engine.md §4).
   */
  severity: SeveritySchema.default('high'),
  note: z.string().min(1).optional(),
  entries: z.array(OfficialListEntrySchema).min(1),
  notices: z.array(OfficialListNoticeSchema).optional(),
  /** Review cadence, e.g. "quarter". */
  reviewEvery: z.string().min(1).optional(),
});
export type OfficialList = z.infer<typeof OfficialListSchema>;

/** `for` on a region reportTo entry: 'all', an indicator category, or an assessment category. */
export const ReportForSchema = z.union([
  z.literal('all'),
  IndicatorCategorySchema,
  AssessmentCategorySchema,
]);
export const REPORT_FOR_VALUES: readonly string[] = [
  'all',
  ...INDICATOR_CATEGORIES,
  ...AssessmentCategorySchema.options,
];

/** A region reporting channel. `for` and `extraSources` are catalog-only. */
export const CatalogReportToSchema = z.strictObject({
  id: Slug,
  name: z.string().min(1),
  for: z.array(ReportForSchema).min(1),
  channels: z.array(ChannelSchema).min(1),
  tip: z.string().min(1).optional(),
  note: z.string().min(1).optional(),
  sourceUrl: HttpsUrlSchema,
  /** Required: the UI shows "Reported by <source>" for non-official entries. */
  sourceType: SourceTypeSchema,
  extraSources: z.array(HttpsUrlSchema).min(1).optional(),
});
export type CatalogReportTo = z.infer<typeof CatalogReportToSchema>;

/**
 * "How to verify this yourself" (spec _root/0003 AC-12): an official page that tells the person how
 * to check an offer. Official pages only, each checked live when added; no entry without one.
 */
export const HowToVerifySchema = z.strictObject({
  id: Slug,
  for: z.array(z.enum(['job', 'investment'])).min(1),
  title: z.string().min(1),
  body: z.string().min(1),
  sourceUrl: HttpsUrlSchema,
  sourceType: z.literal('official'),
});
export type HowToVerify = z.infer<typeof HowToVerifySchema>;

export const RegionSourceSchema = z.strictObject({
  key: z.string().regex(/^[a-z0-9_]+$/, 'expected snake_case key'),
  url: HttpsUrlSchema,
});

export const RegionPackSchema = z
  .strictObject({
    code: RegionCodeSchema,
    name: z.string().min(1),
    version: Semver,
    lastReviewed: z.iso.date(),
    currency: z.string().regex(/^[A-Z]{3}$/, 'expected an ISO-4217 code'),
    summary: z.string().min(1),
    indicators: z.array(RegionIndicatorSchema),
    officialLists: z.array(OfficialListSchema),
    reportTo: z.array(CatalogReportToSchema),
    howToVerify: z.array(HowToVerifySchema).default([]),
    brands: z.array(BrandSchema),
    sources: z.array(RegionSourceSchema),
    brandsNote: z.string().min(1).optional(),
  })
  .superRefine((pack, ctx) => {
    const add = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    for (const id of duplicates(pack.indicators.map((i) => i.id)))
      add('indicators', `duplicate indicator id: ${id}`);
    for (const id of duplicates(pack.reportTo.map((r) => r.id)))
      add('reportTo', `duplicate reportTo id: ${id}`);
    for (const id of duplicates(pack.officialLists.map((l) => l.id)))
      add('officialLists', `duplicate list id: ${id}`);
    for (const id of duplicates(pack.howToVerify.map((v) => v.id)))
      add('howToVerify', `duplicate howToVerify id: ${id}`);
    for (const k of duplicates(pack.sources.map((s) => s.key)))
      add('sources', `duplicate source key: ${k}`);
  });
export type RegionPack = z.infer<typeof RegionPackSchema>;
