// Source link checker (spec _root/0004). Usage (from the repo root): pnpm data:check-sources [--json]
// HEADs every `sourceUrl` / `url` in data/indicators and data/regions. Only `dead` links fail the
// run (exit 1); `unreachable` is shown but exits 0. Exit 2 on a usage or data error: a bad argument,
// an unreadable data file, or a link in the data that is not a valid URL (every one is listed).
// It reads the status code only: response bodies are cancelled, never read.
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { promises as dns } from 'node:dns';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  checkUrl,
  collectUrls,
  exitCodeFor,
  findMalformed,
  formatJson,
  formatTable,
  runPool,
  writeStepSummary,
  type CheckDeps,
  type DataFile,
  type LinkResult,
} from '../src/data-check/index.ts';

const root = join(fileURLToPath(new URL('..', import.meta.url)), '..', '..');
const DATA_DIRS = ['data/indicators', 'data/regions'];
const CONCURRENCY = 4;

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

let json = false;
try {
  json = parseArgs({ options: { json: { type: 'boolean', default: false } }, strict: true }).values
    .json;
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}

function jsonFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return jsonFiles(full);
    return e.isFile() && e.name.endsWith('.json') ? [full] : [];
  });
}

const files: DataFile[] = [];
try {
  for (const dir of DATA_DIRS)
    for (const full of jsonFiles(join(root, dir)).sort())
      files.push({
        file: relative(root, full).replaceAll('\\', '/'),
        json: JSON.parse(readFileSync(full, 'utf8')),
      });
} catch (err) {
  fail(`Could not read the data files: ${err instanceof Error ? err.message : String(err)}`);
}

const collected = collectUrls(files);
const malformed = findMalformed(collected);
if (malformed.length > 0) {
  fail(
    [
      'These links in data/ are not valid URLs:',
      ...malformed.flatMap((m) =>
        m.refs.map((r) => `  ${r.file} › ${r.path}${r.id !== undefined ? ` (${r.id})` : ''}`),
      ),
    ].join('\n'),
  );
}
const deps: CheckDeps = {
  fetch,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  resolve: (host) => dns.resolveAny(host),
};

console.error(`Checking ${collected.length} links (${CONCURRENCY} at a time, 1 per host)…`);
const results: LinkResult[] = await runPool(
  collected,
  (c) => new URL(c.url).hostname,
  CONCURRENCY,
  async (c) => ({ url: c.url, refs: c.refs, ...(await checkUrl(c.url, deps)) }),
);

console.log(json ? formatJson(results) : formatTable(results));
try {
  writeStepSummary(results, process.env, appendFileSync);
} catch (err) {
  console.error(
    `Could not write the job summary: ${err instanceof Error ? err.message : String(err)}`,
  );
}
process.exit(exitCodeFor(results));
