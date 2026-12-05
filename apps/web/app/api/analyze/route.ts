import { catalog, regions } from '../../../lib/engine/catalog';
import { getAssessor } from '../../../lib/engine/assessor';
import { createLinkIntelClient } from '../../../lib/link-intel';
import { createAnalyzeHandler } from './handler';
import { createArcjetGuard } from './guard';

export const runtime = 'nodejs';
export const maxDuration = 15;
export const dynamic = 'force-dynamic';

export const POST = createAnalyzeHandler({
  guard: createArcjetGuard(() => process.env.ARCJET_KEY),
  getAssessor: () => getAssessor(),
  // One client per server instance, so its redirect and domain age caches live as long as the instance.
  urlIntel: createLinkIntelClient(),
  catalog,
  regions,
});
