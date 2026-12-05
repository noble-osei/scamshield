import { regions } from '../../../lib/engine/catalog';
import { createArcjetGuard, REGIONS_RULES } from '../analyze/guard';
import { createRegionsHandler } from './handler';

export const runtime = 'nodejs';

// Next.js answers an unexported method with 405, except HEAD (served through GET) and OPTIONS (204).
// Those two are exported so every non-GET method gets the same 405.
function methodNotAllowed(): Response {
  return Response.json(
    { error: { code: 'method_not_allowed', message: 'Use GET.' } },
    { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store' } },
  );
}

export const HEAD = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

export const GET = createRegionsHandler({
  guard: createArcjetGuard(() => process.env.ARCJET_KEY, REGIONS_RULES, 'regions'),
  regions,
});
