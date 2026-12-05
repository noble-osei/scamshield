// Runs every fixture through analyze() offline: no network, no API key.
// Usage: pnpm --filter @scamshield/core fixtures
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyze,
  loadCoreCatalog,
  loadRegionPack,
  type AiAssessor,
  type AiReview,
  type Assessment,
  type UrlIntelClient,
} from '../src/index.ts';

const coreDir = fileURLToPath(new URL('..', import.meta.url));
const root = join(coreDir, '..', '..');
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

const core = loadCoreCatalog(readJson(join(root, 'data/indicators/core.json')));
const gh = loadRegionPack(readJson(join(root, 'data/regions/gh.json')));
if (!core.ok || !gh.ok) throw new Error('shipped data does not validate');
const catalog = core.data;
const ghPack = gh.data;

interface Fixture {
  id: string;
  category: 'message' | 'link' | 'job' | 'investment' | 'other';
  region: string;
  expected: 'low' | 'suspicious' | 'high';
  text: string;
}

const fixtures = readdirSync(join(coreDir, 'fixtures'))
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => readJson(join(coreDir, 'fixtures', f)) as Fixture);

/**
 * Deterministic fake AI: raises no objection to any rule hit and adds nothing. A hit the AI does
 * not reject is confirmed, so the risk equals the rules-only result; only confidence differs.
 * (A real model can also reject hits and add flags; the unit tests cover those paths.)
 */
const noObjectionAi: AiAssessor = {
  async assess() {
    const review: AiReview = {
      hitReviews: [],
      extraFlags: [],
      claims: [],
      summary: 'Fake AI review.',
    };
    return review;
  },
};

/** Deterministic fake URL intel: nothing flagged, no age. */
const quietUrlIntel: UrlIntelClient = {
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

async function run(f: Fixture, withAi: boolean): Promise<Assessment> {
  return analyze(
    { text: f.text, category: f.category },
    {
      catalog,
      region: f.region === 'gh' ? ghPack : undefined,
      ai: withAi ? noObjectionAi : undefined,
      urlIntel: quietUrlIntel,
    },
  );
}

let degradedOk = 0;
let aiOk = 0;
for (const f of fixtures) {
  const degraded = await run(f, false);
  const withAi = await run(f, true);
  degradedOk += degraded.risk === f.expected ? 1 : 0;
  aiOk += withAi.risk === f.expected ? 1 : 0;
  const mark = (a: Assessment) => `${a.risk}/${a.confidence}${a.risk === f.expected ? '' : ' ✗'}`;
  console.log(
    `${f.id.padEnd(14)} expected ${f.expected.padEnd(10)} degraded ${mark(degraded).padEnd(18)} fake-ai ${mark(withAi).padEnd(18)} flags: ${withAi.flags.map((x) => x.indicatorId).join(', ') || '-'}`,
  );
}
console.log(
  `\n${fixtures.length} fixtures · risk matches expected: degraded ${degradedOk}, fake AI ${aiOk}`,
);
console.log('Fake AI = no objections, no extra flags. A real model can reject hits and add flags.');
