import { analyze } from '../analyze';
import type { CoreCatalog, RegionPack } from '../schemas/catalog';
import type { AiAssessor, UrlIntelClient } from '../types';
import type { EvalOutcome } from './metrics';
import type { EvalItem } from './schema';

/** Offline AI stub: always "unavailable", so analyze() runs in degraded mode (rules + URL intel). */
export const unavailableAi: AiAssessor = {
  async assess() {
    throw new Error('AI unavailable (offline eval)');
  },
};

/** Offline URL intel: nothing flagged, age unknown. */
export const quietUrlIntel: UrlIntelClient = {
  async inspect(urls) {
    return urls.map((input) => ({
      input,
      hops: 0,
      domain: new URL(input).hostname.replace(/^www\./, ''),
      shortener: false,
      safeBrowsing: 'not-flagged' as const,
    }));
  },
};

export interface RunDeps {
  catalog: CoreCatalog;
  regions: Readonly<Record<string, RegionPack>>;
  ai: AiAssessor;
  urlIntel: UrlIntelClient;
  /**
   * Reads an item's `image` (path relative to data/eval/) into bytes. Injected so core does no
   * file I/O. Required if any item has an image: we never silently score an image sample as text.
   */
  loadImage?: (path: string) => Promise<{ mimeType: string; data: Uint8Array<ArrayBuffer> }>;
  /** Called after each item with its result (live mode uses it to note why an item degraded). */
  afterItem?: (scored: Readonly<ScoredItem>) => void | Promise<void>;
}

/** An item plus the text a CLI may show for it (never printed for holdout). */
export interface ScoredItem extends EvalOutcome {
  text: string;
  /** True when no AI review was used (rules only). */
  degraded: boolean;
}

export async function runEval(
  items: readonly EvalItem[],
  deps: RunDeps,
): Promise<{ scored: ScoredItem[]; degraded: number }> {
  const scored: ScoredItem[] = [];
  let degraded = 0;
  for (const item of items) {
    let image: { mimeType: string; data: Uint8Array<ArrayBuffer> } | undefined;
    if (item.image !== undefined) {
      if (!deps.loadImage) throw new Error(`${item.id}: has an image but no loadImage was given`);
      image = await deps.loadImage(item.image);
    }
    const result = await analyze(
      { text: item.text, category: item.category, ...(image ? { image } : {}) },
      {
        catalog: deps.catalog,
        region: deps.regions[item.region],
        ai: deps.ai,
        urlIntel: deps.urlIntel,
      },
    );
    if (result.engine.degraded) degraded += 1;
    const entry: ScoredItem = {
      id: item.id,
      category: item.category,
      expected: item.expected,
      got: result.risk,
      expectedFlags: item.expectedFlags ?? [],
      firedFlags: result.flags.map((f) => f.indicatorId),
      text: item.text,
      degraded: result.engine.degraded,
    };
    scored.push(entry);
    // A frozen deep copy (arrays included): the callback can read the result but not rewrite the authoritative score.
    await deps.afterItem?.(
      Object.freeze({
        ...entry,
        expectedFlags: Object.freeze([...entry.expectedFlags]),
        firedFlags: Object.freeze([...entry.firedFlags]),
      }),
    );
  }
  return { scored, degraded };
}
