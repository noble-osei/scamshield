// Eval runner. Usage (from the repo root): pnpm eval:dev [--demo | --holdout] [--live [--rpm N] [--provider google|anthropic] [--claude-thinking default|low-effort|disabled]] (env: AI_PROVIDER, AI_MODEL, AI_THINKING=default|low|off; never --holdout) [--images --live] [--json]
// Offline by default: no key, no network. Never tune against --holdout (aggregates only).
import { readFileSync, realpathSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  buildLlmHints,
  classifyProviderError,
  AiAssessError,
  createAiAssessor,
  createGenerate,
  createVisionGenerate,
  createThrottle,
  createTranscriber,
  withRetry,
  loadCoreCatalog,
  loadRegionPack,
  ModelNotFoundError,
  withFreeTierLimits,
  type AiModelConfig,
  type AiUsage,
  type ClaudeThinking,
  type ImageTranscriber,
  type VisionGenerateFn,
} from '../src/index.ts';
import {
  computeMetrics,
  assertImageModeForScreenshots,
  loadFixtureHashes,
  neededImagePaths,
  FIXTURE_IMAGE_DIR,
  IMAGE_EVAL_FILES,
  preflightImages,
  WITHHELD_REFUSAL,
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
/** Gemini free tier: roughly 8 requests a minute is safe (one every 7.5 s). */
const DEFAULT_RPM = 8;
/** Claude has no free-tier cap that low; 60 a minute keeps a dev run quick and well inside the tier limits. */
const DEFAULT_CLAUDE_RPM = 60;
/** Only used by this CLI (core src never defaults a model). Anthropic list price per million tokens. */
const CLI_CLAUDE_MODEL = 'claude-haiku-5-5';
const KNOWN_PRICES: Record<string, { in: number; out: number }> = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
};
const percentile = (sorted: number[], p: number): number | undefined =>
  sorted.length === 0
    ? undefined
    : sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
/** setTimeout sleep that stops (and clears its timer) when the item is cancelled. */
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

function fail(message: string, code = 2): never {
  console.error(message);
  process.exit(code);
}

const { values } = parseArgs({
  options: {
    demo: { type: 'boolean', default: false },
    holdout: { type: 'boolean', default: false },
    live: { type: 'boolean', default: false },
    images: { type: 'boolean', default: false },
    offline: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    file: { type: 'string' },
    rpm: { type: 'string' },
    // Live only. The provider defaults to AI_PROVIDER, then google.
    provider: { type: 'string' },
    'claude-thinking': { type: 'string' },
    // USD per million tokens, for the cost line. Claude Haiku 5.5 is built in; pass these for anything else.
    'price-in': { type: 'string' },
    'price-out': { type: 'string' },
  },
});
if (values.live && values.offline) fail('Use only one of --live and --offline.');
if (values.images && !values.live)
  fail(
    '--images needs --live: screenshots are read by the real vision model, so there is no offline run.',
  );

let target;
try {
  target = resolveEvalTarget({
    demo: values.demo,
    holdout: values.holdout,
    file: values.file,
    images: values.images,
  });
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
try {
  assertImageModeForScreenshots(items, values.images);
} catch (err) {
  if (err instanceof EvalUsageError) fail(err.message);
  throw err;
}

// Live image eval uploads bytes as they are: only our synthetic fixtures may go out, and each must
// match the hash stored with its record (exit 2 otherwise).
if (values.images && values.live) {
  try {
    // Only the manifest(s) the items need: a dev run reads the holdout manifest only for a path the dev
    // one does not name, and a broken holdout manifest never surfaces an id.
    const own = target.set === 'holdout' ? 'holdout' : 'dev';
    const other = own === 'dev' ? 'holdout' : 'dev';
    const fixtures = loadFixtureHashes(
      neededImagePaths(items),
      [
        { file: IMAGE_EVAL_FILES[own], holdout: own === 'holdout', required: own === 'holdout' },
        { file: IMAGE_EVAL_FILES[other], holdout: other === 'holdout' },
      ],
      (file) => readFileSync(join(root, file), 'utf8'),
    );
    const imagesReal = realpathSync(join(evalDir, FIXTURE_IMAGE_DIR));
    preflightImages(items, {
      fixtures,
      read: (p) => new Uint8Array(readFileSync(join(evalDir, p))),
      contained: (p) => {
        try {
          const rel = relative(imagesReal, realpathSync(join(evalDir, p)));
          return !rel.startsWith('..') && resolve(rel) !== rel;
        } catch {
          return false;
        }
      },
      withhold: target.aggregateOnly,
    });
  } catch (err) {
    if (err instanceof EvalUsageError) fail(target.aggregateOnly ? WITHHELD_REFUSAL : err.message);
    throw err;
  }
}

// Live mode: this script (not core src/) reads the env and injects the assessor.
// Offline runs never look at the live settings, so a bad AI_PROVIDER or AI_THINKING cannot block them.
const THINKING_FROM_ENV: Record<string, ClaudeThinking> = {
  default: 'default',
  low: 'low-effort',
  off: 'disabled',
};
function resolveProvider(): 'google' | 'anthropic' {
  const name = values.provider ?? process.env.AI_PROVIDER ?? 'google';
  if (name !== 'google' && name !== 'anthropic')
    fail('--provider (or AI_PROVIDER) must be "google" or "anthropic".');
  return name;
}
/** The flag wins; AI_THINKING (default | low | off) is read, and validated, only when there is no flag. */
function resolveThinking(): ClaudeThinking {
  const flag = values['claude-thinking'];
  if (flag !== undefined) {
    if (!['default', 'low-effort', 'disabled'].includes(flag))
      fail('--claude-thinking must be default, low-effort or disabled.');
    return flag as ClaudeThinking;
  }
  const env = process.env.AI_THINKING?.trim();
  if (!env) return 'disabled'; // the production setting; AI_THINKING=default compares against the SDK default
  // Own keys only: `toString` and friends are not settings.
  if (!Object.hasOwn(THINKING_FROM_ENV, env)) fail('AI_THINKING must be default, low or off.');
  return THINKING_FROM_ENV[env]!;
}
const providerName = values.live ? resolveProvider() : 'google';
const claudeThinking = values.live ? resolveThinking() : 'default';
const rpm =
  values.rpm === undefined
    ? providerName === 'anthropic'
      ? DEFAULT_CLAUDE_RPM
      : DEFAULT_RPM
    : Number(values.rpm);
// At least 1: with a lower rate the gap between requests would approach the per-item timeout.
if (!Number.isFinite(rpm) || rpm < 1) fail('--rpm must be a finite number, at least 1.');
interface LiveStats {
  requestsRetried: number;
  fatal?: ModelNotFoundError;
  lastError?: string;
  /** Distinct vision-call failure kinds (class or HTTP status), never content. */
  visionErrors: Set<string>;
  degradedItems: { id: string; reason: string }[];
}
const live: LiveStats = { requestsRetried: 0, degradedItems: [], visionErrors: new Set() };
let ai = unavailableAi;
let vision: ImageTranscriber | undefined;
let mode = 'offline';
let model: string | undefined;
/** Per SDK call: time and tokens, no content. */
const usages: AiUsage[] = [];
if (values.live) {
  const apiKey =
    providerName === 'anthropic'
      ? process.env.ANTHROPIC_API_KEY
      : process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  model = process.env.AI_MODEL?.trim() || (providerName === 'anthropic' ? CLI_CLAUDE_MODEL : '');
  if (!apiKey?.trim() || !model)
    fail(
      providerName === 'anthropic'
        ? '--live --provider anthropic needs ANTHROPIC_API_KEY in the environment.'
        : '--live needs GOOGLE_GENERATIVE_AI_API_KEY and AI_MODEL in the environment.',
    );
  const modelConfig: AiModelConfig = {
    provider: providerName,
    apiKey,
    model,
    maxRetries: 0,
    ...(providerName === 'anthropic' ? { claudeThinking } : {}),
    onUsage: (u) => usages.push(u),
  };
  // A screenshot costs two calls (read, then assess), so each gets half the budget.
  const callRpm = values.images ? rpm / 2 : rpm;
  const paced = withFreeTierLimits(createGenerate(modelConfig), {
    rpm: callRpm,
    now: Date.now,
    sleep,
    model,
    onRetry: (e) => {
      live.requestsRetried += 1;
      console.error(
        `  retry ${e.attempt}/3 in ${(e.delayMs / 1000).toFixed(1)}s (HTTP ${e.failure.status ?? '?'})`,
      );
    },
  });
  const safe = createAiAssessor({
    generate: async (args) => {
      try {
        return await paced(args);
      } catch (err) {
        if (err instanceof ModelNotFoundError) live.fatal = err;
        const f = classifyProviderError(err);
        live.lastError = f.status
          ? `HTTP ${f.status} (${f.kind})`
          : err instanceof Error
            ? err.name
            : 'error';
        throw err;
      }
    },
    hints: buildLlmHints(core.data, gh.data),
    timeoutMs: 15 * 60_000, // retries sleep inside the call; the 10 s production default would cut them off
  });
  // Record the assessor's own failures too (a reply that fails schema validation never reaches the
  // generate wrapper's catch), keeping any more specific HTTP detail that was already noted.
  ai = {
    async assess(req) {
      const result = await safe.assessSafe(req);
      if (!result.ok) {
        live.lastError ??= `${result.error.code}: ${result.error.message}`;
        throw new AiAssessError(result.error);
      }
      return result.review;
    },
  };
  if (values.images) {
    const readImage = createVisionGenerate(modelConfig);
    const wait = createThrottle({ rpm: callRpm, now: Date.now, sleep });
    const pacedVision: VisionGenerateFn = (args) =>
      withRetry(
        async () => {
          await wait(args.abortSignal);
          try {
            return await readImage(args);
          } catch (err) {
            const f = classifyProviderError(err);
            live.lastError = f.status
              ? `HTTP ${f.status} (${f.kind})`
              : err instanceof Error
                ? err.name
                : 'error';
            live.visionErrors.add(live.lastError);
            throw err;
          }
        },
        {
          sleep,
          model: model as string,
          onRetry: (e) => {
            live.requestsRetried += 1;
            console.error(
              `  retry ${e.attempt}/3 in ${(e.delayMs / 1000).toFixed(1)}s (HTTP ${e.failure.status ?? '?'})`,
            );
          },
        },
        args.abortSignal,
      ).catch((err: unknown) => {
        if (err instanceof ModelNotFoundError) live.fatal = err;
        throw err;
      });
    vision = createTranscriber({ generate: pacedVision, timeoutMs: 15 * 60_000 });
  }
  mode = values.images ? 'live+images' : 'live';
  console.error(
    `Live eval: ${providerName} ${model}${providerName === 'anthropic' ? ` (thinking: ${claudeThinking})` : ''}, ${rpm} requests/minute (${items.length} items)`,
  );
}

const startedAt = Date.now();
let done = 0;
let run;
try {
  run = await runEval(items, {
    catalog: core.data,
    regions: { gh: gh.data },
    ai,
    urlIntel: quietUrlIntel,
    loadImage,
    vision,
    imageOnly: values.images,
    afterUnscored: values.live
      ? () => {
          // A missing vision model would fail every remaining screenshot: stop before the next request.
          if (live.fatal) fail(live.fatal.message, 1);
        }
      : undefined,
    afterItem: values.live
      ? (item) => {
          if (live.fatal) fail(live.fatal.message, 1);
          done += 1;
          if (item.degraded)
            live.degradedItems.push({ id: item.id, reason: live.lastError ?? 'unknown' });
          live.lastError = undefined;
          // Holdout: progress without ids.
          console.error(
            target.aggregateOnly
              ? `  [${done}/${items.length}]`
              : `  [${done}/${items.length}] ${item.id}${item.degraded ? ' (degraded)' : ''}`,
          );
        }
      : undefined,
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
const { scored, degraded, unscored } = run;
const durationS = Math.round((Date.now() - startedAt) / 1000);
const metrics: EvalMetrics = computeMetrics(scored);
const wrong = misclassified(scored);
// Live cost and speed: every successful SDK call counted (a retried 429 sleeps outside the timer).
const usageSummary = (() => {
  if (!values.live || usages.length === 0) return undefined;
  const ms = usages.map((u) => u.ms).sort((a, b) => a - b);
  const inTok = usages.reduce((n, u) => n + (u.inputTokens ?? 0), 0);
  const outTok = usages.reduce((n, u) => n + (u.outputTokens ?? 0), 0);
  const known = KNOWN_PRICES[model ?? ''];
  const priceIn = values['price-in'] === undefined ? known?.in : Number(values['price-in']);
  const priceOut = values['price-out'] === undefined ? known?.out : Number(values['price-out']);
  // Degraded items are already in `scored`.
  const checks = scored.length;
  const cost =
    priceIn !== undefined && priceOut !== undefined && Number.isFinite(priceIn + priceOut)
      ? (inTok * priceIn + outTok * priceOut) / 1e6
      : undefined;
  return {
    calls: usages.length,
    latencyMs: { p50: percentile(ms, 50), p95: percentile(ms, 95) },
    tokens: { input: inTok, output: outTok },
    avgTokensPerCheck: checks > 0 ? { input: inTok / checks, output: outTok / checks } : undefined,
    costUsd: cost,
    costPerCheckUsd: cost !== undefined && checks > 0 ? cost / checks : undefined,
  };
})();
// Demo lines with `expectedClaims` (spec _root/0003 AC-13): which of them missed an expected claim.
const withClaims = scored.filter((o) => o.missingClaims !== undefined);
const claimMisses = withClaims.filter((o) => (o.missingClaims?.length ?? 0) > 0);

if (values.json) {
  console.log(
    JSON.stringify(
      {
        set: target.set,
        file: target.file,
        mode,
        ...(model ? { model } : {}),
        degraded,
        // Screenshots the pipeline refused (excluded from the metrics). Holdout: the count only.
        ...(values.images
          ? {
              unscored: target.aggregateOnly
                ? { count: unscored.length }
                : { count: unscored.length, items: unscored },
            }
          : {}),
        ...(!target.aggregateOnly && withClaims.length > 0
          ? {
              expectedClaims: {
                checked: withClaims.length,
                missing: claimMisses.map((o) => ({ id: o.id, claims: o.missingClaims })),
              },
            }
          : {}),
        ...(values.live
          ? {
              live: {
                rpm,
                durationSeconds: durationS,
                retries: live.requestsRetried,
                provider: providerName,
                ...(usageSummary ? { usage: usageSummary } : {}),
                // Holdout: counts only, no ids.
                ...(target.aggregateOnly ? {} : { degradedItems: live.degradedItems }),
              },
            }
          : {}),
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
  if (values.live) {
    console.log(
      `Live run: ${durationS}s at ${rpm} requests/minute, ${live.requestsRetried} retries`,
    );
    if (usageSummary) {
      const u = usageSummary;
      console.log(
        `Per call: p50 ${u.latencyMs.p50}ms, p95 ${u.latencyMs.p95}ms over ${u.calls} calls · tokens in/out ${u.tokens.input}/${u.tokens.output}` +
          (u.costPerCheckUsd !== undefined
            ? ` · cost $${(u.costUsd ?? 0).toFixed(4)} total, $${u.costPerCheckUsd.toFixed(5)} per check (avg ${Math.round(u.avgTokensPerCheck?.input ?? 0)} in / ${Math.round(u.avgTokensPerCheck?.output ?? 0)} out)`
            : ' · cost n/a (pass --price-in and --price-out, USD per million tokens)'),
      );
    }
    if (!target.aggregateOnly)
      for (const d of live.degradedItems) console.log(`  degraded: ${d.id} - ${d.reason}`);
  }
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

  if (metrics.boxHits) {
    console.log(
      `\nBox hits (predicted box centre inside the expected region): ${rateText(metrics.boxHits)}`,
    );
  }
  if (values.images && unscored.length > 0) {
    console.log(
      `\nNOT SCORED: ${unscored.length} of ${items.length} screenshots got no verdict (left out of every number above).`,
    );
    if (!target.aggregateOnly) for (const u of unscored) console.log(`  ${u.id}: ${u.reason}`);
    if (live.visionErrors.size > 0)
      console.log(`  vision call errors: ${[...live.visionErrors].join('; ')}`);
  }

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

// Text report only: with --json the document must stay the only thing on stdout.
if (!target.aggregateOnly && !values.json && withClaims.length > 0) {
  console.log(
    `\nExpected claims: ${withClaims.length - claimMisses.length}/${withClaims.length} items produced all of them`,
  );
  for (const o of claimMisses)
    console.log(`  ${o.id.padEnd(14)} missing claims: ${o.missingClaims?.join(', ')}`);
}

if (target.set === 'demo' && (wrong.length > 0 || claimMisses.length > 0)) {
  console.error(
    `\nDemo check FAILED: ${wrong.length} sample(s) missed the expected level, ${claimMisses.length} missed an expected claim.`,
  );
  process.exit(1);
}
