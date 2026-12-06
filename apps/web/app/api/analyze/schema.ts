import { AssessmentCategorySchema } from '@scamshield/core';
import { z } from 'zod';

export const MAX_TEXT_CHARS = 10_000;
export const MAX_URL_CHARS = 2048;
export const MAX_BODY_BYTES = 64 * 1024;
/** Vercel refuses bodies over 4.5 MB, so the server caps under it (spec _root/0002). */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_MULTIPART_BYTES = Math.round(4.2 * 1024 * 1024);

/** The fields both body types share. Strict on purpose: `guided` arrives later and extends this. */
const analyzeFields = {
  text: z.string().max(MAX_TEXT_CHARS).optional(),
  url: z.string().max(MAX_URL_CHARS).optional(),
  category: AssessmentCategorySchema.optional(),
  region: z.string().optional(),
};

/** The text fields of a multipart request. The image is its own part, so nothing else is required. */
export const MultipartFieldsSchema = z.strictObject(analyzeFields);

export const AnalyzeRequestSchema = z
  .strictObject(analyzeFields)
  .refine((i) => Boolean(i.text?.trim() || i.url?.trim()), {
    message: 'Provide a message or a link.',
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
