import { catalog, regions } from '../../../lib/engine/catalog';
import { getAssessor, IMAGE_AI_TIMEOUT_MS } from '../../../lib/engine/assessor';
import { getTranscriber } from '../../../lib/engine/vision';
import { createLinkIntelClient } from '../../../lib/link-intel';
import { createAnalyzeHandler } from './handler';
import { createArcjetGuard } from './guard';

export const runtime = 'nodejs';
export const maxDuration = 20;
export const dynamic = 'force-dynamic';

export const POST = createAnalyzeHandler({
  guard: createArcjetGuard(() => process.env.ARCJET_KEY),
  getAssessor: (kind) => getAssessor(undefined, kind === 'image' ? IMAGE_AI_TIMEOUT_MS : undefined),
  getTranscriber: () => getTranscriber(),
  // One client per server instance, so its redirect and domain age caches live as long as the instance.
  urlIntel: createLinkIntelClient(),
  catalog,
  regions,
});
