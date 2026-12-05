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

export const HOLDOUT_REFUSAL =
  'Refusing to run the held-out split. It is for reporting only: never tune prompts or weights against it. ' +
  'Pass --holdout to run it (aggregate numbers only).';

export class EvalUsageError extends Error {}

export interface EvalFlags {
  demo: boolean;
  holdout: boolean;
  /** An explicit `--file <path>`, if any. */
  file?: string;
}

/**
 * Chooses the file to run and enforces the holdout guard: any path that names the holdout split
 * (or `--holdout`) is aggregate-only, and naming it without `--holdout` is refused.
 */
export function resolveEvalTarget(flags: EvalFlags): EvalTarget {
  if (flags.demo && flags.holdout)
    throw new EvalUsageError('Use only one of --demo and --holdout.');
  const namesHoldout = flags.file !== undefined && /holdout/i.test(flags.file);
  if (namesHoldout && !flags.holdout) throw new EvalUsageError(HOLDOUT_REFUSAL);
  if (flags.holdout) {
    if (flags.file !== undefined && !namesHoldout)
      throw new EvalUsageError('--holdout cannot be combined with a non-holdout --file.');
    return { set: 'holdout', file: flags.file ?? EVAL_FILES.holdout, aggregateOnly: true };
  }
  if (flags.demo) {
    return { set: 'demo', file: flags.file ?? EVAL_FILES.demo, aggregateOnly: false };
  }
  return { set: 'dev', file: flags.file ?? EVAL_FILES.dev, aggregateOnly: false };
}
