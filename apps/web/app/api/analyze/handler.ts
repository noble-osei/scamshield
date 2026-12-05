import {
  analyze as coreAnalyze,
  type AiAssessor,
  type AnalyzeDeps,
  type CoreCatalog,
  type RegionPack,
} from '@scamshield/core';
import type { AiOutcome } from '../../../lib/engine/assessor';
import { trackAssessor } from '../../../lib/engine/assessor';
import type { Guard } from './guard';
import {
  AnalyzeRequestSchema,
  ERROR_MESSAGE,
  ERROR_STATUS,
  MAX_BODY_BYTES,
  RATE_LIMIT_MESSAGE,
  type ErrorCode,
} from './schema';

export interface AnalyzeHandlerDeps {
  guard: Guard;
  getAssessor: () => AiAssessor | undefined;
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
  arcjetError?: 'key_rejected' | 'config' | 'transient';
  errorName?: string;
}

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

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

    if (!isJsonContentType(request.headers.get('content-type'))) {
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
      return errorResponse('invalid_input', ERROR_MESSAGE.invalid_input, { issues });
    }
    const input = parsed.data;

    const regionCode = input.region ?? 'global';
    const region = regionCode === 'global' ? undefined : deps.regions.get(regionCode);
    if (regionCode !== 'global' && !region) {
      return errorResponse('invalid_region', ERROR_MESSAGE.invalid_region);
    }
    meta.region = regionCode;
    meta.category = input.category;
    meta.textLength = input.text?.length ?? 0;

    const tracked = trackAssessor(deps.getAssessor());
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
    const assessment = await analyze(
      { text: input.text, url: input.url, category: input.category },
      { catalog: deps.catalog, region, ai: tracked.ai, urlIntel: timedIntel },
    );
    meta.linkCount ??= 0;
    meta.linkIntelMs ??= 0;
    meta.inputType = assessment.inputType;
    meta.category = assessment.category;
    meta.urlCount = assessment.links.length;
    meta.risk = assessment.risk;
    meta.confidence = assessment.confidence;
    meta.degraded = assessment.engine.degraded;
    meta.aiFailure = tracked.outcome();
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
