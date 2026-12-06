import { AssessmentCategorySchema } from '@scamshield/core';
import { z } from 'zod';

export const MAX_TEXT_CHARS = 10_000;
export const MAX_URL_CHARS = 2048;
export const MAX_BODY_BYTES = 64 * 1024;
/** Vercel refuses bodies over 4.5 MB, so the server caps under it (spec _root/0002). */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_MULTIPART_BYTES = Math.round(4.2 * 1024 * 1024);

const Channel = z.enum([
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
 * The guided answers (spec _root/0003). Mirrors the spec's `GuidedSchema`, which core exports once
 * PJA-T01 merges; then this block is replaced by that import. Strict: an unknown field is refused.
 */
export const GuidedSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('job'),
    contactChannel: Channel.optional(),
    askedToPay: YesNo.optional(),
    payAmount: z.string().trim().max(40).optional(),
    organisation: z.string().trim().max(100).optional(),
    promise: z.string().trim().max(200).optional(),
  }),
  z.strictObject({
    kind: z.literal('investment'),
    contactChannel: Channel.optional(),
    deposit: z.string().trim().max(40).optional(),
    promisedReturn: z.string().trim().max(100).optional(),
    organisation: z.string().trim().max(100).optional(),
    recruitBonus: YesNo.optional(),
  }),
]);
export type Guided = z.infer<typeof GuidedSchema>;

/** Shown when guided answers arrive with nothing to check (spec _root/0003 AC-2). */
export const GUIDED_ALONE_MESSAGE = 'Paste the message or add a screenshot too.';

const isEmptyObject = (v: unknown): boolean =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0;

/**
 * `guided` as the route receives it. An empty object counts as absent and never reaches
 * `GuidedSchema` (AC-2). In multipart it is one JSON string: parsed first, then checked the same
 * way. A string that is not JSON stays a string, which the schema then refuses with a fixed message.
 */
function guidedField(fromString: boolean) {
  return z.preprocess((v) => {
    let value = v;
    if (fromString && typeof v === 'string') {
      try {
        value = JSON.parse(v);
      } catch {
        return v;
      }
    }
    return isEmptyObject(value) ? undefined : value;
  }, GuidedSchema.optional());
}

/** The fields both body types share. Strict on purpose. */
const baseFields = {
  text: z.string().max(MAX_TEXT_CHARS).optional(),
  url: z.string().max(MAX_URL_CHARS).optional(),
  category: AssessmentCategorySchema.optional(),
  region: z.string().optional(),
};

/** Guided answers belong to a job or investment check, and must match the category. */
function checkGuided(
  input: { category?: string | undefined; guided?: Guided | undefined },
  ctx: z.core.$RefinementCtx,
): void {
  if (input.guided && input.guided.kind !== input.category) {
    ctx.addIssue({
      code: 'custom',
      path: ['guided', 'kind'],
      message: 'Guided answers must match the category (job or investment).',
    });
  }
}

/** The text fields of a multipart request. The image is its own part, so nothing else is required. */
export const MultipartFieldsSchema = z
  .strictObject({ ...baseFields, guided: guidedField(true) })
  .superRefine(checkGuided);

export const AnalyzeRequestSchema = z
  .strictObject({ ...baseFields, guided: guidedField(false) })
  .superRefine((i, ctx) => {
    checkGuided(i, ctx);
    if (!i.text?.trim() && !i.url?.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: i.guided ? GUIDED_ALONE_MESSAGE : 'Provide a message or a link.',
      });
    }
  });
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

export type ErrorCode =
  | 'invalid_json'
  | 'invalid_input'
  | 'invalid_region'
  | 'forbidden'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'rate_limited'
  | 'image_unreadable'
  | 'internal'
  | 'ai_unavailable'
  | 'unavailable';

export const ERROR_STATUS: Record<ErrorCode, number> = {
  invalid_json: 400,
  invalid_input: 400,
  invalid_region: 400,
  forbidden: 403,
  payload_too_large: 413,
  unsupported_media_type: 415,
  rate_limited: 429,
  image_unreadable: 422,
  internal: 500,
  ai_unavailable: 503,
  unavailable: 503,
};

export const ERROR_MESSAGE: Record<Exclude<ErrorCode, 'rate_limited'>, string> = {
  invalid_json: "We couldn't read that request.",
  invalid_input: 'Paste a message or a link (up to 10,000 characters).',
  invalid_region: "That region isn't available yet.",
  forbidden: "This request was blocked. If you're using the site normally, try again in a moment.",
  payload_too_large: "That's too long to check. Paste up to 10,000 characters.",
  unsupported_media_type: 'Send the check as JSON.',
  image_unreadable:
    "We couldn't make out the text in that image. Try a clearer screenshot or paste the message.",
  internal: 'Something went wrong on our side. Please try again.',
  ai_unavailable:
    "We couldn't read the screenshot right now. Paste the message text instead, or try again later.",
  unavailable: 'Checking is temporarily unavailable. Please try again later.',
};

export const RATE_LIMIT_MESSAGE = {
  minute: "You've run a lot of checks in a short time. Please wait a minute and try again.",
  day: "You've reached today's limit of checks. Please try again tomorrow.",
} as const;

/** Image specific wording for the two codes an upload can trigger (spec _root/0002 AC-2, AC-3). */
export const IMAGE_ERROR_MESSAGE = {
  payload_too_large:
    'That image is too large. Use a screenshot under 4 MB or let the page shrink it.',
  unsupported_media_type: 'Upload a PNG, JPEG or WebP image.',
} as const;
