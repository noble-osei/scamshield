// TypeScript 6 does not auto-include @types/*; this test reads fixtures and data with node:fs.
/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { extract } from './index';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const fixturesDir = join(root, 'packages/core/fixtures');

const FixtureSchema = z.strictObject({
  id: z.string().min(1),
  category: z.enum(['message', 'link', 'job', 'investment', 'other']),
  region: z.string(),
  expected: z.enum(['low', 'suspicious', 'high']),
  text: z.string().min(1),
  expectedFlags: z.array(z.string()).optional(),
  from: z.enum(['synthetic-dev', 'demo']),
});
type Fixture = z.infer<typeof FixtureSchema>;

const readJsonl = (rel: string): Array<{ id: string; text: string }> =>
  readFileSync(join(root, rel), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as { id: string; text: string });

const fixtures: Fixture[] = readdirSync(fixturesDir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => FixtureSchema.parse(JSON.parse(readFileSync(join(fixturesDir, f), 'utf8'))));
const byId = new Map(fixtures.map((f) => [f.id, f]));

const core = JSON.parse(readFileSync(join(root, 'data/indicators/core.json'), 'utf8')) as {
  brands: Array<{ name: string; domains: string[] }>;
};
const gh = JSON.parse(readFileSync(join(root, 'data/regions/gh.json'), 'utf8')) as {
  brands: Array<{ name: string; domains: string[] }>;
};
const brands = [...core.brands, ...gh.brands];

describe('fixtures', () => {
  it('has at least 15 valid fixtures with unique ids and matching file names', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(15);
    expect(byId.size).toBe(fixtures.length);
    for (const f of readdirSync(fixturesDir).filter((n) => n.endsWith('.json'))) {
      const parsed = FixtureSchema.parse(JSON.parse(readFileSync(join(fixturesDir, f), 'utf8')));
      expect(f).toBe(`${parsed.id}.json`);
    }
  });

  it('never uses a held-out sample (ids and texts are disjoint from synthetic-holdout)', () => {
    const holdout = readJsonl('data/eval/synthetic-holdout.jsonl');
    expect(holdout.length).toBeGreaterThan(0);
    const holdoutIds = new Set(holdout.map((h) => h.id));
    const holdoutTexts = new Set(holdout.map((h) => h.text));
    for (const f of fixtures) {
      expect(holdoutIds.has(f.id), `${f.id} is in holdout`).toBe(false);
      expect(holdoutTexts.has(f.text), `${f.id} text is in holdout`).toBe(false);
    }
  });

  it('every fixture is copied verbatim from synthetic-dev or demo', () => {
    const sources = {
      'synthetic-dev': readJsonl('data/eval/synthetic-dev.jsonl'),
      demo: readJsonl('data/eval/demo/demo.jsonl'),
    };
    for (const f of fixtures) {
      const src = sources[f.from].find((r) => r.id === f.id);
      expect(src, `${f.id} not found in ${f.from}`).toBeDefined();
      expect(f.text).toBe(src?.text);
    }
  });

  it('extract() offsets index the original text for every fixture', () => {
    for (const f of fixtures) {
      const r = extract(f.text, { brands });
      const items = [
        ...r.urls,
        ...r.phones,
        ...r.emails,
        ...r.money,
        ...r.percentages,
        ...r.deadlines,
        ...r.orgs,
        ...r.featureHits,
      ];
      for (const item of items) {
        expect(f.text.slice(item.start, item.end), `${f.id}: ${JSON.stringify(item)}`).toBe(
          item.text,
        );
      }
    }
  });

  it('extracts the key signals from known fixtures', () => {
    const get = (id: string) => {
      const f = byId.get(id);
      if (!f) throw new Error(`missing fixture ${id}`);
      return extract(f.text, { brands });
    };
    expect(get('syn-scam-028').urls.map((u) => u.text)).toEqual(['parcelgo-redelivery.help/pay']);
    expect(get('syn-scam-028').deadlines.map((d) => d.text)).toEqual(['within 2 hours']);
    expect(get('syn-scam-025').emails[0]?.freeProvider).toBe(true);
    expect(get('demo-2').money[0]).toMatchObject({ currency: 'GHS', amount: 350 });
    expect(get('demo-2').phones[0]?.kind).toBe('masked');
    expect(get('demo-2').features).toEqual(
      expect.arrayContaining(['job_context', 'payment_request', 'deadline', 'claims_institution']),
    );
    expect(get('demo-1').features).toEqual(
      expect.arrayContaining(['requests_secret_code', 'deadline', 'claims_institution']),
    );
    expect(get('syn-scam-018').features).toContain('high_return_percentage');
    expect(get('syn-scam-027').features).toEqual(
      expect.arrayContaining(['high_return_percentage', 'short_timeframe']),
    );
    expect(get('syn-scam-012').features).toContain('requests_secret_code');
  });

  it('does not raise secret-code or payment signals on the legitimate fixtures', () => {
    for (const f of fixtures.filter((x) => x.expected === 'low')) {
      const r = extract(f.text, { brands });
      expect(r.features, f.id).not.toContain('requests_secret_code');
      expect(r.features, f.id).not.toContain('payment_request');
      expect(r.features, f.id).not.toContain('high_return_percentage');
      expect(r.features, f.id).not.toContain('deadline');
    }
  });
});
