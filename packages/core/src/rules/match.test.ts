// TypeScript 6 does not auto-include @types/*; this test reads the shipped data with node:fs.
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadCoreCatalog, loadRegionPack } from '../catalog/loaders';
import { extract } from '../extract';
import { score } from '../score';
import type { AssessmentCategory, InputType } from '../schemas/common';
import { matchRules } from './match';
import { officialListWording } from './official-lists';
import { buildSupersedesMap } from './supersedes';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (rel: string): unknown => JSON.parse(readFileSync(join(root, rel), 'utf8'));
const core = loadCoreCatalog(read('data/indicators/core.json'));
const gh = loadRegionPack(read('data/regions/gh.json'));
if (!core.ok || !gh.ok) throw new Error('shipped data does not validate');
const catalog = core.data;
const region = gh.data;
const brands = [...catalog.brands, ...region.brands];

function run(
  text: string,
  opts: { category?: AssessmentCategory; inputType?: InputType; withRegion?: boolean } = {},
) {
  const features = extract(text, { brands });
  return matchRules(
    { text, inputType: opts.inputType ?? 'text', category: opts.category },
    features,
    catalog,
    opts.withRegion === false ? undefined : region,
  );
}
const ids = (hits: Array<{ indicatorId: string }>) => hits.map((h) => h.indicatorId);

describe('matchRules: eligibility (appliesTo)', () => {
  it('considers every indicator when the category is unknown', () => {
    // prize bait applies to message/link/image/job/investment/other; wrong-transfer does not apply to 'job'
    const text = 'I sent money by mistake, please send it back';
    expect(ids(run(text))).toContain('wrong-transfer-reversal');
  });

  it('skips an indicator whose appliesTo does not include the category', () => {
    const text = 'I sent money by mistake, please send it back';
    expect(ids(run(text, { category: 'message' }))).toContain('wrong-transfer-reversal');
    expect(ids(run(text, { category: 'job' }))).not.toContain('wrong-transfer-reversal');
    expect(ids(run(text, { category: 'investment' }))).not.toContain('wrong-transfer-reversal');
  });

  it("includes indicators that apply to 'image' for image (and mixed) input", () => {
    const text = 'I sent money by mistake, please send it back';
    // wrong-transfer applies to message/image/other: a 'job' category normally excludes it,
    // but image input makes the 'image' entry count.
    expect(ids(run(text, { category: 'job', inputType: 'image' }))).toContain(
      'wrong-transfer-reversal',
    );
    expect(ids(run(text, { category: 'job', inputType: 'mixed' }))).toContain(
      'wrong-transfer-reversal',
    );
    expect(ids(run(text, { category: 'job', inputType: 'text' }))).not.toContain(
      'wrong-transfer-reversal',
    );
  });

  it('uses only core indicators when no region pack is active', () => {
    const text = 'Send your MoMo PIN to approve the prompt.';
    expect(ids(run(text, { withRegion: false })).some((i) => i.startsWith('gh-'))).toBe(false);
    expect(ids(run(text))).toContain('gh-momo-pin-request');
  });
});

describe('matchRules: evidence and sources', () => {
  it('maps keyword spans back to the original text', () => {
    const text = '😀  URGENT!!  Reply   within 2 hours';
    const hit = run(text).find((h) => h.indicatorId === 'urgency-pressure');
    expect(hit).toBeDefined();
    for (const e of hit!.evidence) {
      expect(e.kind).toBe('text');
      if (e.kind === 'text') expect(text.slice(e.start, e.end)).toBe(e.quote);
    }
    expect(hit!.matchedKeywords).toContain('urgent');
    expect(hit!.matchedFeatures).toContain('deadline');
    expect(hit!.source).toBe('rule');
  });

  it('marks link-only hits as url-intel with url evidence', () => {
    const link = {
      input: 'http://bad.example',
      hops: 0,
      domain: 'bad.example',
      shortener: false,
      safeBrowsing: 'flagged' as const,
    };
    const hit = matchRules(
      { text: 'Click', inputType: 'text', links: [link] },
      extract('Click'),
      catalog,
    ).find((h) => h.indicatorId === 'safe-browsing-flagged');
    expect(hit?.source).toBe('url-intel');
    expect(hit?.evidence[0]).toMatchObject({
      kind: 'url',
      part: 'reputation',
      url: 'http://bad.example',
    });
    expect(hit?.severity).toBe('critical');
  });

  it('every hit carries at least one piece of evidence', () => {
    const text =
      'URGENT: SecureBank. Reply with the 6-digit code within 15 minutes. Pay GHS 200. Dear customer';
    for (const h of run(text)) expect(h.evidence.length, h.indicatorId).toBeGreaterThan(0);
  });
});

describe('matchRules: context features need an action (CONTEXT_FEATURES)', () => {
  it('job_context alone does not raise upfront-fee-job; with payment_request it does', () => {
    expect(ids(run('Shortlisted candidates will be contacted for an interview.'))).not.toContain(
      'upfront-fee-job',
    );
    expect(ids(run('Pay GHS 200 to activate your account.'))).not.toContain('upfront-fee-job'); // no job context
    const both = run('You have the job. Pay GHS 200 for your uniform.');
    expect(ids(both)).toContain('upfront-fee-job');
    const hit = both.find((h) => h.indicatorId === 'upfront-fee-job');
    expect(hit?.matchedFeatures).toEqual(
      expect.arrayContaining(['job_context', 'payment_request']),
    );
  });

  it('a keyword still raises such an indicator on its own', () => {
    expect(ids(run('Please pay the registration fee.'))).toContain('upfront-fee-job');
  });

  it('claims_institution alone does not raise authority-impersonation or free-email-for-company', () => {
    const text = 'Ecobank: Your account XXXX4521 was debited GHS 200.00.';
    expect(extract(text, { brands }).features).toContain('claims_institution');
    expect(ids(run(text))).not.toContain('authority-impersonation');
    expect(ids(run(text))).not.toContain('free-email-for-company');
  });

  it('the Armed Forces notice that says "do not pay" has no payment_request and no upfront-fee hit', () => {
    const text =
      'The Ghana Armed Forces recruitment portal is now open at apply.mil.gh. Recruitment is free of charge. Do not pay anybody for forms or placement.';
    expect(extract(text, { brands }).features).not.toContain('payment_request');
    expect(ids(run(text))).not.toContain('upfront-fee-job');
  });
});

describe('matchRules: official lists (spec §4)', () => {
  it('SEC list: critical, only with investment context, evidence = name + source URL', () => {
    const hit = run('Join Ghana Vest today.', { category: 'investment' }).find(
      (h) => h.indicatorId === 'gh-sec-unlicensed',
    );
    expect(hit).toBeDefined();
    expect(hit).toMatchObject({
      severity: 'critical',
      source: 'official-list',
      weight: catalog.scoring.weights.critical,
    });
    expect(hit!.evidence[0]).toMatchObject({ kind: 'text', quote: 'Ghana Vest' });
    expect(hit!.evidence[1]).toMatchObject({
      kind: 'url',
      url: 'https://sec.gov.gh/?p=32549',
      detail: 'Named in an official notice by Securities and Exchange Commission, Ghana',
    });
  });

  it('CSA alias list: high (not critical), weight 4', () => {
    const hit = run('Darazz Ghana pays well', { category: 'investment' }).find(
      (h) => h.indicatorId === 'gh-csa-investment-aliases',
    );
    expect(hit).toMatchObject({
      severity: 'high',
      source: 'official-list',
      weight: catalog.scoring.weights.high,
    });
  });

  it('does not match outside investment context (category message, no investment signal)', () => {
    for (const name of ['Mazzuma', 'Ghana Vest', 'KUKA', 'Smart Gain', 'NIO Platform']) {
      const hits = run(`I paid for lunch with ${name} today`, { category: 'message' });
      expect(ids(hits), name).not.toContain('gh-sec-unlicensed');
      expect(ids(hits), name).not.toContain('gh-csa-investment-aliases');
    }
  });

  it('matches when an investment indicator or high-return feature hits, even with unknown category', () => {
    expect(ids(run('Ghana Vest'))).not.toContain('gh-sec-unlicensed'); // no context
    expect(ids(run('Earn 3% every day with Ghana Vest'))).toContain('gh-sec-unlicensed'); // feature
    expect(ids(run('Ghana Vest referral bonus'))).toContain('gh-sec-unlicensed'); // investment indicator
  });

  it('matches aliases and whole phrases only, case-insensitively, without fuzzy matching', () => {
    const inv = { category: 'investment' as const };
    expect(ids(run('We trade with CWPC', inv))).toContain('gh-sec-unlicensed'); // alias
    expect(ids(run('expect option broker', inv))).toContain('gh-sec-unlicensed'); // alias, other case
    expect(ids(run('Smart Gains Ltd', inv))).not.toContain('gh-sec-unlicensed'); // not the whole word
    expect(ids(run('Ghana Vests', inv))).not.toContain('gh-sec-unlicensed');
    expect(ids(run('Ghana Vist', inv))).not.toContain('gh-sec-unlicensed'); // no fuzzy matching
  });

  it('does nothing without a region pack', () => {
    expect(
      ids(run('Join Ghana Vest', { category: 'investment', withRegion: false })),
    ).not.toContain('gh-sec-unlicensed');
  });

  it('uses the required wording and never says "is a scam"', () => {
    const w = officialListWording({ issuer: 'Securities and Exchange Commission, Ghana' }, [
      'Ghana Vest',
    ]);
    expect(w.why).toContain(
      'named in an official notice by Securities and Exchange Commission, Ghana',
    );
    expect(`${w.title} ${w.why}`.toLowerCase()).not.toMatch(
      /is a scam|are a scam|scammer|fraudster/,
    );
  });
});

describe('supersedes: one scam pattern is not counted twice (spec §3)', () => {
  const text = 'Wrong transfer, please reverse the money';
  const ctx = { degraded: true, textLength: 100 };

  it('the wrong-transfer message hits both indicators before supersedes is applied', () => {
    expect(ids(run(text))).toEqual(
      expect.arrayContaining(['wrong-transfer-reversal', 'gh-momo-fake-reversal']),
    );
  });

  it('without supersedes the two high indicators stack to high (the bug)', () => {
    const r = score(run(text), { ...ctx }, catalog.scoring);
    expect(r.weightSum).toBe(8);
    expect(r.risk).toBe('high');
  });

  it('with supersedes it counts once: suspicious, and the evidence merges', () => {
    const r = score(run(text), { ...ctx, supersedes: buildSupersedesMap(region) }, catalog.scoring);
    expect(ids(r.confirmed)).toEqual(['gh-momo-fake-reversal']);
    expect(r.superseded).toEqual([{ id: 'wrong-transfer-reversal', by: 'gh-momo-fake-reversal' }]);
    expect(r.weightSum).toBe(4);
    expect(r.risk).toBe('suspicious');
    expect(r.confirmed[0]?.matchedKeywords).toEqual(
      expect.arrayContaining(['wrong transfer', 'reverse the money']),
    );
  });

  it('the shipped wrong-transfer fixture no longer double counts', () => {
    const fixture = read('packages/core/fixtures/syn-scam-002.json') as {
      text: string;
      category: AssessmentCategory;
    };
    const hits = run(fixture.text, { category: fixture.category });
    expect(ids(hits)).toEqual(
      expect.arrayContaining(['wrong-transfer-reversal', 'gh-momo-fake-reversal']),
    );
    const withMap = score(
      hits,
      { ...ctx, supersedes: buildSupersedesMap(region) },
      catalog.scoring,
    );
    const without = score(hits, { ...ctx }, catalog.scoring);
    expect(ids(withMap.confirmed)).not.toContain('wrong-transfer-reversal');
    expect(ids(withMap.confirmed)).toContain('gh-momo-fake-reversal');
    expect(withMap.weightSum).toBe(without.weightSum - catalog.scoring.weights.high);
  });
});
