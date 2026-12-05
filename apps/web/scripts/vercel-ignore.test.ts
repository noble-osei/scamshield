import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(__dirname, 'vercel-ignore.sh');
const SKIP = 0;
const BUILD = 1;

let repo: string;

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, stdio: 'pipe', encoding: 'utf8' });

function commit(files: string[]) {
  for (const f of files) {
    const p = join(repo, f);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, `${Math.random()}\n`);
  }
  git('add', '-A');
  git('commit', '-qm', 'change');
}

function runIn(cwd: string, env: Record<string, string> = {}): number | null {
  const full: NodeJS.ProcessEnv = { PATH: process.env.PATH, NODE_ENV: 'test', ...env };
  return spawnSync('sh', [SCRIPT], { cwd, env: full }).status;
}

/** Runs the script the way Vercel does: from apps/web inside the repo. */
function run(env: Record<string, string> = {}) {
  mkdirSync(join(repo, 'apps/web'), { recursive: true });
  return runIn(join(repo, 'apps/web'), env);
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'vercel-ignore-'));
  git('init', '-q');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 't');
  git('config', 'commit.gpgsign', 'false');
  commit(['README.md', 'apps/web/app/page.tsx']);
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('vercel-ignore.sh', () => {
  it.each([
    ['docs', ['docs/plan.md']],
    ['root and nested markdown', ['AGENTS.md', 'apps/web/AGENTS.md']],
    ['eval data', ['data/eval/holdout.json']],
    ['CI config', ['.github/workflows/ci.yml']],
    ['agent config', ['.claude/settings.json']],
    ['a mix of ignorable paths', ['docs/design.md', 'data/eval/a.json', 'CLAUDE.md']],
  ])('skips the build for %s only', (_name, files) => {
    commit(files);
    expect(run()).toBe(SKIP);
  });

  it.each([
    ['the web app', ['apps/web/app/page.tsx']],
    ['core', ['packages/core/src/index.ts']],
    ['indicators', ['data/indicators/core.json']],
    ['regions', ['data/regions/gh.json']],
    ['root package.json', ['package.json']],
    ['the lockfile', ['pnpm-lock.yaml']],
    ['the workspace file', ['pnpm-workspace.yaml']],
    ['vercel.json', ['apps/web/vercel.json']],
    ['an app file mixed with docs', ['docs/plan.md', 'apps/web/app/page.tsx']],
  ])('builds when %s changed', (_name, files) => {
    commit(files);
    expect(run()).toBe(BUILD);
  });

  it('diffs against VERCEL_GIT_PREVIOUS_SHA when it is set', () => {
    const previous = git('rev-parse', 'HEAD').trim();
    commit(['apps/web/app/page.tsx']);
    commit(['docs/plan.md']);
    // HEAD^ alone is docs-only, but the previous deployment predates the app change.
    expect(run()).toBe(SKIP);
    expect(run({ VERCEL_GIT_PREVIOUS_SHA: previous })).toBe(BUILD);
  });

  it('builds when a supplied previous SHA is not in the clone (shallow clone)', () => {
    // Otherwise an app change between that deployment and HEAD^ would never ship.
    commit(['apps/web/app/page.tsx']);
    commit(['docs/plan.md']);
    expect(run({ VERCEL_GIT_PREVIOUS_SHA: 'a'.repeat(40) })).toBe(BUILD);
  });

  it('builds when an app file is moved into docs/ (rename reports the source path)', () => {
    mkdirSync(join(repo, 'docs'), { recursive: true });
    git('mv', 'apps/web/app/page.tsx', 'docs/archived-source.txt');
    git('commit', '-qm', 'move');
    expect(run()).toBe(BUILD);
  });

  it('skips when a rename stays inside ignorable paths', () => {
    commit(['docs/a.md']);
    git('mv', 'docs/a.md', 'docs/b.md');
    git('commit', '-qm', 'rename');
    expect(run()).toBe(SKIP);
  });

  it('builds when there is nothing to compare against', () => {
    const root = mkdtempSync(join(tmpdir(), 'vercel-ignore-one-'));
    try {
      const g = (...a: string[]) => execFileSync('git', a, { cwd: root, stdio: 'pipe' });
      g('init', '-q');
      g('config', 'user.email', 't@example.com');
      g('config', 'user.name', 't');
      g('config', 'commit.gpgsign', 'false');
      writeFileSync(join(root, 'a.md'), 'x');
      g('add', '-A');
      g('commit', '-qm', 'first');
      expect(runIn(root)).toBe(BUILD);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('builds when run outside a git repository', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vercel-ignore-nogit-'));
    try {
      expect(runIn(dir)).toBe(BUILD);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
