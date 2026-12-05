// Eval runner. Usage (from the repo root): pnpm eval:dev [--demo | --holdout] [--live] [--json]
// Offline by default: no key, no network. Never tune against --holdout (aggregates only).
import { readFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  buildLlmHints,
  createGoogleAssessor,
  loadCoreCatalog,
  loadRegionPack,
} from '../src/index.ts';
import {
  computeMetrics,
  EvalUsageError,
  misclassified,
  parseEvalJsonl,
  quietUrlIntel,
  resolveEvalTarget,
  runEval,
  unavailableAi,
  type EvalMetrics,
  type Rate,
  RISK_LEVELS,
} from '../src/eval/index.ts';

const root = join(fileURLToPath(new URL('..', import.meta.url)), '..', '..');
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const pct = (r: Rate) => (r.accuracy === null ? 'n/a' : `${(r.accuracy * 100).toFixed(1)}%`);
const rateText = (r: Rate) => `${pct(r)} (${r.correct}/${r.total})`;
const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
const evalDir = join(root, 'data/eval');
/** Reads an eval image (path relative to data/eval/) in memory only; refuses paths outside it. */
async function loadImage(path: string) {
  const full = resolve(evalDir, path);
  const rel = relative(evalDir, full);
  const mimeType = IMAGE_MIME[extname(full).toLowerCase()];
  if (rel.startsWith('..') || resolve(rel) === rel || !mimeType)
    throw new Error(`bad eval image path: ${path}`);
  return { mimeType, data: new Uint8Array(readFileSync(full)) };
}
const THROTTLE_MS = 1000;

function fail(message: string, code = 2): never {
  console.error(message);
  process.exit(code);
}

const { values } = parseArgs({
  options: {
    demo: { type: 'boolean', default: false },
    holdout: { type: 'boolean', default: false },
    live: { type: 'boolean', default: false },
    offline: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    file: { type: 'string' },
  },
});
if (values.live && values.offline) fail('Use only one of --live and --offline.');

let target;
try {
  target = resolveEvalTarget({ demo: values.demo, holdout: values.holdout, file: values.file });
} catch (err) {
  if (err instanceof EvalUsageError) fail(err.message);
  throw err;
}

const core = loadCoreCatalog(readJson(join(root, 'data/indicators/core.json')));
const gh = loadRegionPack(readJson(join(root, 'data/regions/gh.json')));
if (!core.ok || !gh.ok) fail('shipped data does not validate', 1);

let items;
try {
  items = parseEvalJsonl(readFileSync(join(root, target.file), 'utf8'), target.file);
} catch (err) {
  // Holdout: no item ids or content in errors (a duplicate-id message would leak an id).
  fail(
    target.aggregateOnly
      ? `${target.file}: the holdout file failed validation (details withheld by design).`
      : err instanceof Error
        ? err.message
        : String(err),
    1,
  );
}

// Live mode: this script (not core src/) reads the env and injects the assessor.
let ai = unavailableAi;
let mode = 'offline';
let model: string | undefined;
if (values.live) {
  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  model = process.env.AI_MODEL;
  if (!apiKey?.trim() || !model?.trim())
    fail('--live needs GOOGLE_GENERATIVE_AI_API_KEY and AI_MODEL in the environment.');
  ai = createGoogleAssessor({ apiKey, model, hints: buildLlmHints(core.data, gh.data) });
  mode = 'live';
}

let run;
try {
  run = await runEval(items, {
    catalog: core.data,
    regions: { gh: gh.data },
    ai,
    urlIntel: quietUrlIntel,
    loadImage,
    afterItem: values.live ? () => new Promise((r) => setTimeout(r, THROTTLE_MS)) : undefined,
  });
} catch (err) {
  // Holdout: never surface item ids or paths (e.g. an unreadable image's filename).
  fail(
    target.aggregateOnly
      ? 'Holdout run failed while scoring an item (details withheld by design).'
      : err instanceof Error
        ? err.message
        : String(err),
    1,
  );
}
const { scored, degraded } = run;
const metrics: EvalMetrics = computeMetrics(scored);
const wrong = misclassified(scored);

if (values.json) {
  console.log(
    JSON.stringify(
      {
        set: target.set,
        file: target.file,
        mode,
        ...(model ? { model } : {}),
        degraded,
        metrics,
        // Holdout: aggregates only.
        ...(target.aggregateOnly
          ? {}
          : {
              misclassified: wrong.map((o) => ({
                id: o.id,
                category: o.category,
                expected: o.expected,
                got: o.got,
                flags: o.firedFlags,
                text: o.text,
              })),
            }),
      },
      null,
      2,
    ),
  );
} else {
  console.log(
    `Eval: ${target.set} (${metrics.total} items) · mode: ${mode}${model ? ` · model: ${model}` : ''}${degraded ? ` · degraded results: ${degraded}/${metrics.total}` : ''}`,
  );
  console.log(`\nOverall accuracy: ${rateText(metrics.overall)}`);
  console.log('By category:');
  for (const [cat, r] of Object.entries(metrics.byCategory))
    console.log(`  ${cat.padEnd(11)} ${rateText(r)}`);

  console.log('\nConfusion matrix (rows = expected, columns = got)');
  console.log(`${''.padEnd(12)}${RISK_LEVELS.map((l) => l.padStart(11)).join('')}`);
  for (const e of RISK_LEVELS)
    console.log(
      `${e.padEnd(12)}${RISK_LEVELS.map((g) => String(metrics.confusion[e][g]).padStart(11)).join('')}`,
    );

  console.log(
    `\nFalse negatives (scam scored low, the worst error): ${metrics.falseNegatives}` +
      `\nFalse positives (legit scored suspicious/high):     ${metrics.falsePositives}` +
      `\nUnder-warned (expected high, got suspicious):       ${metrics.underWarned}` +
      `\nOver-warned (expected suspicious, got high):        ${metrics.overWarned}`,
  );
  const fr = metrics.flagRecall;
  console.log(
    `\nExpected-flag recall: ${fr.recall === null ? 'n/a' : `${(fr.recall * 100).toFixed(1)}%`} (${fr.found}/${fr.expected} flags, ${fr.itemsWithFlags} items)`,
  );

  if (target.aggregateOnly) {
    console.log('\nHoldout run: aggregate numbers only (no per-item details by design).');
  } else if (wrong.length === 0) {
    console.log('\nNo misclassified items.');
  } else {
    console.log(`\nMisclassified (${wrong.length})`);
    for (const o of wrong) {
      const preview = o.text.replace(/\s+/g, ' ').slice(0, 70);
      console.log(
        `  ${o.id.padEnd(14)} expected ${o.expected.padEnd(10)} got ${o.got.padEnd(10)} flags: ${o.firedFlags.join(', ') || '-'}\n    "${preview}${o.text.length > 70 ? '…' : ''}"`,
      );
    }
  }
}

if (target.set === 'demo' && wrong.length > 0) {
  console.error(`\nDemo check FAILED: ${wrong.length} sample(s) missed the expected level.`);
  process.exit(1);
}
