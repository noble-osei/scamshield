import { AssessmentCategorySchema } from '@scamshield/core';
import { z } from 'zod';

export const MAX_TEXT_CHARS = 10_000;
export const MAX_URL_CHARS = 2048;
export const MAX_BODY_BYTES = 64 * 1024;

/** Strict on purpose: `guided` and `image` arrive in P3 and extend this schema. */
export const AnalyzeRequestSchema = z
  .strictObject({
    text: z.string().max(MAX_TEXT_CHARS).optional(),
    url: z.string().max(MAX_URL_CHARS).optional(),
    category: AssessmentCategorySchema.optional(),
    region: z.string().optional(),
  })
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
  | 'internal'
  | 'unavailable';

export const ERROR_STATUS: Record<ErrorCode, number> = {
  invalid_json: 400,
  invalid_input: 400,
  invalid_region: 400,
  forbidden: 403,
  payload_too_large: 413,
  unsupported_media_type: 415,
  rate_limited: 429,
  internal: 500,
  unavailable: 503,
};

export const ERROR_MESSAGE: Record<Exclude<ErrorCode, 'rate_limited'>, string> = {
  invalid_json: "We couldn't read that request.",
  invalid_input: 'Paste a message or a link (up to 10,000 characters).',
  invalid_region: "That region isn't available yet.",
  forbidden: "This request was blocked. If you're using the site normally, try again in a moment.",
  payload_too_large: "That's too long to check. Paste up to 10,000 characters.",
  unsupported_media_type: 'Send the check as JSON.',
  internal: 'Something went wrong on our side. Please try again.',
  unavailable: 'Checking is temporarily unavailable. Please try again later.',
};

export const RATE_LIMIT_MESSAGE = {
  minute: "You've run a lot of checks in a short time. Please wait a minute and try again.",
  day: "You've reached today's limit of checks. Please try again tomorrow.",
} as const;
