import type { RegionPack } from '@scamshield/core';
import type { Guard } from '../analyze/guard';
import { ERROR_MESSAGE, ERROR_STATUS, RATE_LIMIT_MESSAGE, type ErrorCode } from '../analyze/schema';

export interface RegionsHandlerDeps {
  guard: Guard;
  regions: ReadonlyMap<string, RegionPack>;
  log?: (line: Record<string, unknown>) => void;
}

const NO_STORE = { 'Cache-Control': 'no-store' } as const;
export const CACHE_CONTROL = 'public, max-age=3600';

function errorResponse(
  code: Extract<ErrorCode, 'forbidden' | 'rate_limited' | 'unavailable'>,
  message: string,
  headers?: Record<string, string>,
): Response {
  return Response.json(
    { error: { code, message } },
    { status: ERROR_STATUS[code], headers: { ...NO_STORE, ...headers } },
  );
}

/** Arcjet first, then the list. Same fail-closed (config faults) and fail-open (transient) rules as /api/analyze. */
export function createRegionsHandler(deps: RegionsHandlerDeps) {
  const log = deps.log ?? ((line) => console.log(JSON.stringify(line)));

  return async function handle(request: Request): Promise<Response> {
    const guard = await deps.guard(request);
    let response: Response;
    if (guard.kind === 'unconfigured' || guard.kind === 'key_rejected' || guard.kind === 'config') {
      response = errorResponse('unavailable', ERROR_MESSAGE.unavailable);
    } else if (guard.kind === 'deny') {
      response =
        guard.cause === 'rate'
          ? errorResponse('rate_limited', RATE_LIMIT_MESSAGE.minute, {
              'Retry-After': String(guard.retryAfterSeconds),
            })
          : errorResponse('forbidden', ERROR_MESSAGE.forbidden);
    } else {
      response = Response.json(
        {
          regions: [
            { code: 'global', name: 'Global' },
            ...[...deps.regions.values()].map(({ code, name }) => ({ code, name })),
          ],
        },
        // A fail-open answer had no Arcjet allow verdict, so it must not fill a shared cache.
        { headers: { 'Cache-Control': guard.kind === 'allow' ? CACHE_CONTROL : 'no-store' } },
      );
    }
    log({ route: 'regions', status: response.status, arcjet: guard.kind });
    return response;
  };
}
