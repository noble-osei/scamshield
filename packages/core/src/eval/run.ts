import { analyze } from '../analyze';
import { deterministicClaimKind } from '../claims';
import type { ClaimKind } from '../schemas/assessment';
import type { CoreCatalog, RegionPack } from '../schemas/catalog';
import {
  ImageUnreadableError,
  TranscriptionFailedError,
  type AiAssessor,
  type ImageTranscriber,
  type UrlIntelClient,
} from '../types';
import { boxHit, type EvalOutcome } from './metrics';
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
  /** The vision path, injected like `ai`. Needed to score screenshots (spec _root/0002). */
  vision?: ImageTranscriber;
  /**
   * Send screenshot items as the image alone (no `text`), the way a person uploads one. The line's
   * `text` is the ground truth the screenshot was drawn from and must not reach the pipeline.
   */
  imageOnly?: boolean;
  /** Called after each item with its result (live mode uses it to note why an item degraded). */
  /** Called when a screenshot gets no verdict; may throw to stop the run (e.g. a missing vision model). */
  afterUnscored?: (item: Readonly<UnscoredItem>) => void | Promise<void>;
  afterItem?: (scored: Readonly<ScoredItem>) => void | Promise<void>;
}

/** An item plus the text a CLI may show for it (never printed for holdout). */
export interface ScoredItem extends EvalOutcome {
  text: string;
  /** Expected claim kinds (demo lines) the run did not produce. Empty when all were. */
  missingClaims?: readonly ClaimKind[];
  /** True when no AI review was used (rules only). */
  degraded: boolean;
}

/** A screenshot the pipeline refused: no verdict exists, so it is reported, not scored. */
export interface UnscoredItem {
  id: string;
  reason: 'unreadable' | 'transcription-failed';
}

export interface RunResult {
  scored: ScoredItem[];
  degraded: number;
  /** Excluded from the metrics: always shown by the CLI, since dropping them would flatter accuracy. */
  unscored: UnscoredItem[];
}

export async function runEval(items: readonly EvalItem[], deps: RunDeps): Promise<RunResult> {
  const scored: ScoredItem[] = [];
  const unscored: UnscoredItem[] = [];
  let degraded = 0;
  for (const item of items) {
    let image: { mimeType: string; data: Uint8Array<ArrayBuffer> } | undefined;
    if (item.image !== undefined) {
      if (!deps.loadImage) throw new Error(`${item.id}: has an image but no loadImage was given`);
      image = await deps.loadImage(item.image);
    }
    const asImageOnly = image !== undefined && deps.imageOnly === true;
    let result;
    try {
      result = await analyze(
        {
          ...(asImageOnly ? {} : { text: item.text }),
          category: item.category,
          ...(item.guided ? { guided: item.guided } : {}),
          ...(image ? { image } : {}),
        },
        {
          catalog: deps.catalog,
          region: deps.regions[item.region],
          ai: deps.ai,
          urlIntel: deps.urlIntel,
          ...(deps.vision ? { vision: deps.vision } : {}),
        },
      );
    } catch (err) {
      if (err instanceof ImageUnreadableError) unscored.push({ id: item.id, reason: 'unreadable' });
      else if (err instanceof TranscriptionFailedError)
        unscored.push({ id: item.id, reason: 'transcription-failed' });
      else throw err;
      await deps.afterUnscored?.(unscored[unscored.length - 1]!);
      continue;
    }
    const boxHits = item.expectedRegions?.map((r) =>
      result.flags
        .filter((f) => f.indicatorId === r.flag)
        .flatMap((f) => f.evidence)
        .some((e) => e.kind === 'image' && e.box !== undefined && boxHit(e.box, r.region)),
    );
    const claimKinds = new Set(result.claims?.flatMap((c) => deterministicClaimKind(c) ?? []));
    const missingClaims = item.expectedClaims?.filter((k) => !claimKinds.has(k));
    if (result.engine.degraded) degraded += 1;
    const entry: ScoredItem = {
      id: item.id,
      category: item.category,
      expected: item.expected,
      got: result.risk,
      expectedFlags: item.expectedFlags ?? [],
      firedFlags: result.flags.map((f) => f.indicatorId),
      ...(boxHits ? { boxHits } : {}),
      ...(missingClaims ? { missingClaims } : {}),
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
        ...(entry.boxHits ? { boxHits: Object.freeze([...entry.boxHits]) } : {}),
        ...(entry.missingClaims ? { missingClaims: Object.freeze([...entry.missingClaims]) } : {}),
      }),
    );
  }
  return { scored, degraded, unscored };
}
