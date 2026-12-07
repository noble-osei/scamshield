import {
  analyze as coreAnalyze,
  ImageUnreadableError,
  SCREENSHOT_NOT_READ_LINE,
  SCREENSHOT_UNREADABLE_LINE,
  TranscriptionFailedError,
  type AiAssessor,
  type AnalyzeDeps,
  type Assessment,
  type CoreCatalog,
  type ImageTranscriber,
  type RegionPack,
} from '@scamshield/core';
import type { AiOutcome } from '../../../lib/engine/assessor';
import { trackAssessor } from '../../../lib/engine/assessor';
import { sanitizeImage, sniffImageType } from '../../../lib/engine/image';
import { imageLimiter, type ConcurrencyLimiter } from '../../../lib/engine/limiter';
import type { Guard } from './guard';
import { readMultipart } from './multipart';
import {
  AnalyzeRequestSchema,
  ERROR_MESSAGE,
  GUIDED_ALONE_MESSAGE,
  ERROR_STATUS,
  IMAGE_ERROR_MESSAGE,
  MAX_BODY_BYTES,
  RATE_LIMIT_MESSAGE,
  type AnalyzeRequest,
  type ErrorCode,
} from './schema';

export interface AnalyzeHandlerDeps {
  guard: Guard;
  /** `image` checks get the shorter 4.5 s assessment cap (spec _root/0002 AC-11). */
  getAssessor: (kind?: 'text' | 'image') => AiAssessor | undefined;
  /** Reads a screenshot into text segments. Without it an image check cannot be read (AC-9). */
  getTranscriber?: () => ImageTranscriber | undefined;
  /** Caps concurrent image sanitizing (2 per instance, 2 s wait). Tests inject a fake. */
  imageLimiter?: ConcurrencyLimiter;
  /** Network link facts (redirects, domain age). Optional: without it core still checks every link offline. */
  urlIntel?: AnalyzeDeps['urlIntel'];
  analyze?: typeof coreAnalyze;
  catalog: CoreCatalog;
  regions: ReadonlyMap<string, RegionPack>;
  log?: (line: Record<string, unknown>) => void;
  now?: () => number;
}

interface LogMeta {
  arcjet: 'allow' | 'deny:rate' | 'deny:bot' | 'deny:shield' | 'error';
  inputType?: string;
  category?: string;
  region?: string;
  textLength?: number;
  urlCount?: number;
  /** Links sent to link intel. Counts only, never the URLs. */
  linkCount?: number;
  linkIntelMs?: number;
  risk?: string;
  confidence?: string;
  degraded?: boolean;
  aiFailure?: AiOutcome;
  /** The provider's HTTP status when the text assessment failed with one (e.g. 503). */
  aiStatus?: number;
  /** The provider that answered the text assessment (`anthropic` | `google`). Absent when none did. */
  aiProvider?: string;
  /** Image requests only: the provider that read the screenshot. Absent when none did. */
  visionProvider?: string;
  /** Image requests only: the provider's HTTP status when the last screenshot read attempt failed with one. */
  visionStatus?: number;
  /** Image requests only: provider calls made to read the screenshot (1, or 2 after a retry). */
  visionAttempts?: number;
  /** Image requests only: sizes and the outcome, never the bytes, the name or the transcript. */
  imageBytes?: number;
  imageWidth?: number;
  imageHeight?: number;
  /** How the request ended, apart from how the screenshot was read (`transcription`). */
  imageOutcome?:
    'answered' | 'unreadable' | 'transcription_failed' | 'too_large' | 'bad_type' | 'busy';
  /**
   * How reading the screenshot went. `failed` and `unreadable` can still end in a 200 when pasted text
   * carried the answer. `skipped`: the request was refused before any reading.
   */
  transcription?: 'read' | 'unreadable' | 'failed' | 'skipped';
  arcjetError?: 'key_rejected' | 'config' | 'transient';
  errorName?: string;
}

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function isMultipartContentType(header: string | null): boolean {
  return (header?.split(';')[0]?.trim().toLowerCase() ?? '') === 'multipart/form-data';
}

function errorResponse(
  code: ErrorCode,
  message: string,
  extra?: { issues?: { path: string; message: string }[]; headers?: Record<string, string> },
): Response {
  return Response.json(
    { error: { code, message, ...(extra?.issues ? { issues: extra.issues } : {}) } },
    { status: ERROR_STATUS[code], headers: { ...NO_STORE, ...extra?.headers } },
  );
}

type BodyResult = { ok: true; text: string } | { ok: false };

/** Reads the body but gives up as soon as it passes the cap, so a huge upload is never buffered. */
async function readCappedBody(request: Request): Promise<BodyResult> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { ok: false };
  if (!request.body) return { ok: true, text: '' };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return { ok: false };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}

function isJsonContentType(header: string | null): boolean {
  return (header?.split(';')[0]?.trim().toLowerCase() ?? '') === 'application/json';
}

/**
 * The pipeline from spec web/0001, in order: Arcjet, content type and size, JSON, Zod, region,
 * analyze. Everything is injected so tests run offline. Exactly one log line is written per request
 * and it carries metadata only.
 */
export function createAnalyzeHandler(deps: AnalyzeHandlerDeps) {
  const analyze = deps.analyze ?? coreAnalyze;
  const log = deps.log ?? ((line) => console.log(JSON.stringify(line)));
  const now = deps.now ?? (() => Date.now());

  async function run(request: Request, meta: LogMeta): Promise<Response> {
    const guard = await deps.guard(request);
    if (guard.kind === 'unconfigured' || guard.kind === 'key_rejected' || guard.kind === 'config') {
      meta.arcjet = 'error';
      if (guard.kind !== 'unconfigured') meta.arcjetError = guard.kind;
      return errorResponse('unavailable', ERROR_MESSAGE.unavailable);
    }
    if (guard.kind === 'error') {
      meta.arcjet = 'error';
      meta.arcjetError = 'transient';
    }
    if (guard.kind === 'deny') {
      meta.arcjet = `deny:${guard.cause}`;
      if (guard.cause === 'rate') {
        return errorResponse('rate_limited', RATE_LIMIT_MESSAGE[guard.window], {
          headers: { 'Retry-After': String(guard.retryAfterSeconds) },
        });
      }
      return errorResponse('forbidden', ERROR_MESSAGE.forbidden);
    }

    const contentType = request.headers.get('content-type');
    let input: AnalyzeRequest;
    let upload: Uint8Array<ArrayBuffer> | undefined;
    if (isMultipartContentType(contentType)) {
      const form = await readMultipart(request);
      if (!form.ok) {
        if (form.code === 'payload_too_large') {
          meta.imageOutcome = 'too_large';
          meta.transcription = 'skipped';
          return errorResponse('payload_too_large', IMAGE_ERROR_MESSAGE.payload_too_large);
        }
        return errorResponse('invalid_input', ERROR_MESSAGE.invalid_input, { issues: form.issues });
      }
      input = form.fields;
      upload = form.image;
    } else {
      if (!isJsonContentType(contentType)) {
        return errorResponse('unsupported_media_type', ERROR_MESSAGE.unsupported_media_type);
      }
      const body = await readCappedBody(request);
      if (!body.ok) return errorResponse('payload_too_large', ERROR_MESSAGE.payload_too_large);

      let json: unknown;
      try {
        json = JSON.parse(body.text);
      } catch {
        return errorResponse('invalid_json', ERROR_MESSAGE.invalid_json);
      }

      const parsed = AnalyzeRequestSchema.safeParse(json);
      if (!parsed.success) {
        // Field paths and fixed messages only. Zod's "unrecognized key" text carries the submitted key name.
        const issues = parsed.error.issues.map((i) => ({
          path: i.path.map(String).join('.'),
          message: i.code === 'unrecognized_keys' ? 'Unknown field.' : i.message,
        }));
        // Guided answers with nothing to check get their own sentence as the headline too.
        const message = issues.some((i) => i.message === GUIDED_ALONE_MESSAGE)
          ? GUIDED_ALONE_MESSAGE
          : ERROR_MESSAGE.invalid_input;
        return errorResponse('invalid_input', message, { issues });
      }
      input = parsed.data;
    }

    const regionCode = input.region ?? 'global';
    const region = regionCode === 'global' ? undefined : deps.regions.get(regionCode);
    if (regionCode !== 'global' && !region) {
      return errorResponse('invalid_region', ERROR_MESSAGE.invalid_region);
    }
    meta.region = regionCode;
    meta.category = input.category;
    meta.textLength = input.text?.length ?? 0;

    // Byte sniffing and the re-encode happen before anything reaches the AI (AC-2, AC-4).
    let image: { mimeType: string; data: Uint8Array<ArrayBuffer> } | undefined;
    if (upload) {
      meta.imageBytes = upload.byteLength;
      meta.transcription = 'skipped';
      if (!sniffImageType(upload)) {
        meta.imageOutcome = 'bad_type';
        return errorResponse('unsupported_media_type', IMAGE_ERROR_MESSAGE.unsupported_media_type);
      }
      // Only a few images are re-encoded at once. A request that waits too long is turned away.
      const bytes = upload;
      const slot = await (deps.imageLimiter ?? imageLimiter).run(() => sanitizeImage(bytes));
      if (!slot.ok) {
        meta.imageOutcome = 'busy';
        return errorResponse('ai_unavailable', ERROR_MESSAGE.ai_unavailable);
      }
      const clean = slot.value;
      if (!clean.ok) {
        meta.imageOutcome = 'bad_type';
        return errorResponse('unsupported_media_type', IMAGE_ERROR_MESSAGE.unsupported_media_type);
      }
      meta.imageWidth = clean.image.width;
      meta.imageHeight = clean.image.height;
      image = { mimeType: clean.image.mimeType, data: clean.image.data };
    }

    const tracked = trackAssessor(deps.getAssessor(image ? 'image' : 'text'));
    const intel = deps.urlIntel;
    // Times the call and counts the links. The URLs themselves never reach the log line.
    const timedIntel: AnalyzeDeps['urlIntel'] = intel && {
      async inspect(urls) {
        const began = now();
        meta.linkCount = urls.length;
        try {
          return await intel.inspect(urls);
        } finally {
          meta.linkIntelMs = now() - began;
        }
      },
    };
    // Records how many provider calls the screenshot read made and how the last one failed.
    const base = image ? deps.getTranscriber?.() : undefined;
    const vision: ImageTranscriber | undefined = base && {
      transcribe: (img, observer) =>
        base.transcribe(img, {
          onAttempt(a) {
            meta.visionAttempts = a.attempt;
            if (a.ok && a.provider) meta.visionProvider = a.provider;
            if (a.ok || a.status === undefined) delete meta.visionStatus;
            else meta.visionStatus = a.status;
            observer?.onAttempt?.(a);
          },
        }),
    };
    let assessment: Assessment;
    try {
      assessment = await analyze(
        {
          text: input.text,
          url: input.url,
          category: input.category,
          ...(image ? { image } : {}),
          // Never logged: nothing from `guided` reaches `meta`.
          ...(input.guided ? { guided: input.guided } : {}),
        },
        {
          catalog: deps.catalog,
          region,
          ai: tracked.ai,
          aiObserver: {
            onAttempt(a) {
              if (a.ok && a.provider) meta.aiProvider = a.provider;
            },
          },
          urlIntel: timedIntel,
          ...(image ? { vision } : {}),
        },
      );
      if (image) {
        meta.imageOutcome = 'answered';
        // Core says in `unverified` when it dropped the screenshot, so the log follows its decision.
        meta.transcription = assessment.unverified.includes(SCREENSHOT_NOT_READ_LINE)
          ? 'failed'
          : assessment.unverified.includes(SCREENSHOT_UNREADABLE_LINE)
            ? 'unreadable'
            : 'read';
      }
    } catch (err) {
      // Core throws these for image only input. With pasted text it answers on the text itself.
      if (err instanceof ImageUnreadableError) {
        meta.imageOutcome = 'unreadable';
        meta.transcription = 'unreadable';
        return errorResponse('image_unreadable', ERROR_MESSAGE.image_unreadable);
      }
      if (err instanceof TranscriptionFailedError) {
        meta.imageOutcome = 'transcription_failed';
        meta.transcription = 'failed';
        return errorResponse('ai_unavailable', ERROR_MESSAGE.ai_unavailable);
      }
      throw err;
    }
    meta.linkCount ??= 0;
    meta.linkIntelMs ??= 0;
    meta.inputType = assessment.inputType;
    meta.category = assessment.category;
    meta.urlCount = assessment.links.length;
    meta.risk = assessment.risk;
    meta.confidence = assessment.confidence;
    meta.degraded = assessment.engine.degraded;
    meta.aiFailure = tracked.outcome();
    const aiStatus = tracked.status();
    if (aiStatus !== undefined) meta.aiStatus = aiStatus;
    return Response.json(assessment, { status: 200, headers: NO_STORE });
  }

  return async function handle(request: Request): Promise<Response> {
    const started = now();
    const meta: LogMeta = { arcjet: 'allow' };
    let response: Response;
    try {
      response = await run(request, meta);
    } catch (err) {
      // Name only: the message of an unexpected error could contain user content.
      meta.errorName = err instanceof Error ? err.name : 'unknown';
      response = errorResponse('internal', ERROR_MESSAGE.internal);
    }
    log({ route: 'analyze', status: response.status, latencyMs: now() - started, ...meta });
    return response;
  };
}
