import { regions } from '../../../lib/engine/catalog';
import { createArcjetGuard, REGIONS_RULES } from '../analyze/guard';
import { createRegionsHandler } from './handler';

export const runtime = 'nodejs';

// Only GET is exported, so Next.js answers other methods with 405.
export const GET = createRegionsHandler({
  guard: createArcjetGuard(() => process.env.ARCJET_KEY, REGIONS_RULES, 'regions'),
  regions,
});
