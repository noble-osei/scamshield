import { z } from 'zod';
import type { Feature } from './features';
import {
  EvidenceSchema,
  LinkInfoSchema,
  ClaimKindSchema,
  ClaimSchema,
  type SafeBrowsingThreat,
} from './schemas/assessment';
import {
  AssessmentCategorySchema,
  InputTypeSchema,
  RegionSchema,
  RiskLevelSchema,
  SeveritySchema,
} from './schemas/common';
import type { CoreCatalog, RegionPack } from './schemas/catalog';
import { GuidedSchema } from './schemas/guided';

// ---------------------------------------------------------------------------
// Extraction output (docs/specs/p1-engine.md §1; produced by `extract()`).
// Every item carries offsets into the ORIGINAL text: `text === original.slice(start, end)`.
// ---------------------------------------------------------------------------

export interface Span {
  /** Inclusive start offset (UTF-16 code units) into the original text. */
  start: number;
  /** Exclusive end offset into the original text. */
  end: number;
}

export interface TextSpan extends Span {
  /** The original text slice. */
  text: string;
}

export interface ExtractedUrl extends TextSpan {
  /** Lower-cased host without `www.`, e.g. `parcelgo-redelivery.help`. */
  host: string;
  /** Absolute form with `https://` added when the text had no scheme. Never fetched by core. */
  href: string;
  hasScheme: boolean;
}

export interface ExtractedPhone extends TextSpan {
  kind: 'ghana-local' | 'ghana-intl' | 'international' | 'masked';
  /** E.164 for Ghana numbers and international numbers; the masked form for masked numbers. */
  value: string;
}

export interface ExtractedEmail extends TextSpan {
  domain: string;
  /** True for gmail/yahoo/outlook/hotmail style providers. */
  freeProvider: boolean;
}

export type CurrencyCode = 'GHS' | 'USD' | 'NGN' | 'GBP' | 'EUR';

export interface ExtractedMoney extends TextSpan {
  amount: number;
  currency: CurrencyCode;
}

export interface ExtractedPercentage extends TextSpan {
  value: number;
  period?: 'day' | 'week' | 'month' | 'year';
  /** A "within/in N days|weeks" timeframe tied to the percentage, in days. */
  timeframeDays?: number;
}

export interface ExtractedDeadline extends TextSpan {
  kind: 'window' | 'date' | 'urgency';
  /** Length of a relative window ("within 2 hours") in seconds. */
  seconds?: number;
}

export interface ExtractedOrg extends TextSpan {
  kind: 'brand' | 'proper-noun' | 'sender';
  /** Catalog brand name when kind is `brand`. */
  brand?: string;
}

/** A feature flag derived from the text, with the span that triggered it. */
export interface FeatureHit extends TextSpan {
  feature: Feature;
}

export interface Features {
  /** All URLs found (bare domains included). */
  urls: ExtractedUrl[];
  /** First 5 distinct hrefs: the ones URL intel will inspect (project.md §10). */
  urlsToAnalyze: string[];
  phones: ExtractedPhone[];
  emails: ExtractedEmail[];
  money: ExtractedMoney[];
  percentages: ExtractedPercentage[];
  deadlines: ExtractedDeadline[];
  orgs: ExtractedOrg[];
  /** Unique features derivable from text. URL-intel features are not set here. */
  features: Feature[];
  /** Evidence for each feature in `features`. */
  featureHits: FeatureHit[];
}

// ---------------------------------------------------------------------------
// Rule hits
// ---------------------------------------------------------------------------

export const RuleHitSchema = z.strictObject({
  indicatorId: z.string().min(1),
  severity: SeveritySchema,
  weight: z.number().int().positive(),
  source: z.enum(['rule', 'url-intel', 'official-list']),
  /** AGENTS.md: every flag needs evidence, so every hit does too. */
  evidence: z.array(EvidenceSchema).min(1),
  matchedKeywords: z.array(z.string()),
  matchedFeatures: z.array(z.string()),
});
export type RuleHit = z.infer<typeof RuleHitSchema>;

// ---------------------------------------------------------------------------
// AI assessor contract (implemented by A5; docs/specs/p1-engine.md §6)
// ---------------------------------------------------------------------------

export const AiRequestSchema = z.strictObject({
  /** Untrusted user content. Implementations must put it in a delimited data block. */
  text: z.string().optional(),
  image: z.strictObject({ mimeType: z.string().min(1), data: z.instanceof(Uint8Array) }).optional(),
  inputType: InputTypeSchema,
  category: AssessmentCategorySchema.optional(),
  /**
   * The person's optional answers (spec _root/0003 AC-3). Untrusted: implementations put them in
   * their own delimited block, marked as the person's account. Never content, never logged.
   */
  guided: GuidedSchema.optional(),
  region: RegionSchema,
  regionSummary: z.string().optional(),
  ruleHits: z.array(RuleHitSchema),
  links: z.array(LinkInfoSchema),
});
export type AiRequest = z.infer<typeof AiRequestSchema>;

export const AiHitReviewSchema = z.strictObject({
  indicatorId: z.string().min(1),
  /**
   * `reject` on a critical hit is valid here, but `score()` ignores it: an AI can never reject a
   * critical hit (docs/specs/p1-engine.md §5). It lowers confidence instead.
   */
  verdict: z.enum(['confirm', 'reject']),
  reason: z.string().min(1),
});

export const AiExtraFlagSchema = z.strictObject({
  /**
   * Lowercase slug without the `ai:` prefix. It becomes the Assessment flag's
   * `indicatorId: 'ai:<slug>'`, so it must satisfy the same pattern as that id (tested).
   */
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().min(1),
  why: z.string().min(1),
  severity: SeveritySchema,
  /** Verbatim quotes from the input. Flags whose quotes are not found are dropped. */
  quotes: z.array(z.string().min(1)).min(1),
});

/** A claim as the AI returns it: the Assessment claim plus an optional `kind` (default `other`). */
export const AiClaimSchema = ClaimSchema.extend({ kind: ClaimKindSchema.optional() });
export type AiClaim = z.infer<typeof AiClaimSchema>;

export const AiReviewSchema = z.strictObject({
  hitReviews: z.array(AiHitReviewSchema),
  extraFlags: z.array(AiExtraFlagSchema),
  claims: z.array(AiClaimSchema),
  /** Score clamps this to at most one band above the rule result, and only with evidence. */
  suggestedRisk: RiskLevelSchema.optional(),
  /** False when an image could not be read; lowers confidence. */
  imageReadable: z.boolean().optional(),
  summary: z.string().min(1),
});
export type AiReview = z.infer<typeof AiReviewSchema>;

/** One provider call made while assessing. Carries no content. */
export interface AiAttempt {
  attempt: number;
  ok: boolean;
  /** Which provider answered (or failed), e.g. `anthropic` or `google`. */
  provider?: string;
  /** The provider's HTTP status when the call failed with one. */
  status?: number;
}

export interface AiObserver {
  onAttempt?: (attempt: AiAttempt) => void;
}

export interface AiAssessor {
  assess(req: AiRequest, observer?: AiObserver): Promise<AiReview>;
}

// ---------------------------------------------------------------------------
// URL intel contract (implemented by P2; P1 uses a fake)
// ---------------------------------------------------------------------------

/**
 * What the network could tell us about one link (spec _root/0001): no address checks, those are
 * `checkDomain`'s job and always run. `analyze()` merges the two into a `LinkInfo`.
 */
export interface LinkNetworkInfo {
  /** The URL as submitted (one of `urlsToAnalyze`). */
  input: string;
  finalUrl?: string;
  hops: number;
  domainAgeDays?: number;
  safeBrowsing: 'flagged' | 'not-flagged' | 'unavailable';
  /** Set with `flagged`: the threat type and when Google's cached answer ends (ISO time). */
  safeBrowsingThreat?: SafeBrowsingThreat;
  safeBrowsingExpiresAt?: string;
}

export interface UrlIntelClient {
  inspect(urls: string[]): Promise<LinkNetworkInfo[]>;
}

// ---------------------------------------------------------------------------
// Vision contract (spec _root/0002): a screenshot becomes text segments with boxes
// ---------------------------------------------------------------------------

/** Normalized box `[x, y, width, height]`, 0..1, origin top left. */
export type NormalizedBox = [number, number, number, number];

export interface TranscriptSegment {
  text: string;
  box: NormalizedBox;
}

export interface ImageTranscript {
  /** False when the model could not read text in the image. */
  readable: boolean;
  segments: TranscriptSegment[];
  /** The segments' text joined with `\n`. */
  text: string;
}

/** One provider call made while reading a screenshot. Carries no content. */
export interface TranscribeAttempt {
  attempt: number;
  ok: boolean;
  /** The provider's HTTP status when the call failed with one. */
  status?: number;
  /** Which provider made the call, e.g. `anthropic` or `google`. */
  provider?: string;
}

export interface TranscribeObserver {
  onAttempt?: (attempt: TranscribeAttempt) => void;
}

export interface ImageTranscriber {
  /** Throws when the call fails (quota, overload, timeout, schema, provider). */
  transcribe(
    image: NonNullable<AiRequest['image']>,
    observer?: TranscribeObserver,
  ): Promise<ImageTranscript>;
}

/** The screenshot has no readable text (spec _root/0002 AC-8). Carries no content. */
export class ImageUnreadableError extends Error {
  constructor() {
    super('image_unreadable');
    this.name = 'ImageUnreadableError';
  }
}

/** The screenshot could not be transcribed and there is no pasted text to fall back on (AC-9). Carries no content. */
export class TranscriptionFailedError extends Error {
  constructor() {
    super('transcription_failed');
    this.name = 'TranscriptionFailedError';
  }
}

// ---------------------------------------------------------------------------
// Orchestrator dependencies
// ---------------------------------------------------------------------------

export interface AnalyzeDeps {
  ai?: AiAssessor;
  /** Receives each AI call (provider and status, no content) so the route can log them. */
  aiObserver?: AiObserver;
  /** Reads a screenshot into text segments with boxes (spec _root/0002). Without it, image input fails like a transcription error. */
  vision?: ImageTranscriber;
  urlIntel?: UrlIntelClient;
  catalog: CoreCatalog;
  region?: RegionPack;
  now?: () => Date;
  id?: () => string;
}
