export type EvalSet = 'dev' | 'demo' | 'holdout';

export interface EvalTarget {
  set: EvalSet;
  /** Repo-relative path of the JSONL file. */
  file: string;
  /** Holdout prints aggregate numbers only: no item text, ids or misclassified details. */
  aggregateOnly: boolean;
}

export const EVAL_FILES: Record<EvalSet, string> = {
  dev: 'data/eval/synthetic-dev.jsonl',
  demo: 'data/eval/demo/demo.jsonl',
  holdout: 'data/eval/synthetic-holdout.jsonl',
};

/** Screenshot sets (`--images`): rendered from made-up messages, scored through the real vision path. */
export const IMAGE_EVAL_FILES: Record<'dev' | 'holdout', string> = {
  dev: 'data/eval/synthetic-screenshots-dev.jsonl',
  holdout: 'data/eval/synthetic-screenshots-holdout.jsonl',
};

export const HOLDOUT_REFUSAL =
  'Refusing to run the held-out split. It is for reporting only: never tune prompts or weights against it. ' +
  'Pass --holdout to run it (aggregate numbers only).';

export class EvalUsageError extends Error {}

export interface EvalFlags {
  demo: boolean;
  holdout: boolean;
  /** An explicit `--file <path>`, if any. */
  file?: string;
  /** Run the screenshot set instead of the text set (spec _root/0002 AC-13). */
  images?: boolean;
}

/**
 * Chooses the file to run and enforces the holdout guard: any path that names the holdout split
 * (or `--holdout`) is aggregate-only, and naming it without `--holdout` is refused.
 */
export function resolveEvalTarget(flags: EvalFlags): EvalTarget {
  if (flags.demo && flags.holdout)
    throw new EvalUsageError('Use only one of --demo and --holdout.');
  if (flags.images && flags.demo)
    throw new EvalUsageError('--images cannot be combined with --demo.');
  const files = flags.images ? IMAGE_EVAL_FILES : EVAL_FILES;
  const namesHoldout = flags.file !== undefined && /holdout/i.test(flags.file);
  if (namesHoldout && !flags.holdout) throw new EvalUsageError(HOLDOUT_REFUSAL);
  if (flags.holdout) {
    if (flags.file !== undefined && !namesHoldout)
      throw new EvalUsageError('--holdout cannot be combined with a non-holdout --file.');
    return { set: 'holdout', file: flags.file ?? files.holdout, aggregateOnly: true };
  }
  if (flags.demo) {
    return { set: 'demo', file: flags.file ?? EVAL_FILES.demo, aggregateOnly: false };
  }
  return { set: 'dev', file: flags.file ?? files.dev, aggregateOnly: false };
}

/**
 * Screenshot records only make sense as an image eval. Run without `--images`, the image is never
 * read and the record is scored from its ground-truth `text`, which would look like an image result.
 */
export function assertImageModeForScreenshots(
  items: readonly { image?: string | undefined }[],
  images: boolean,
): void {
  if (!images && items.some((i) => i.image !== undefined))
    throw new EvalUsageError(
      'This file has screenshot records: run it with --images --live (without --images the images are never read).',
    );
}
