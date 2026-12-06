import { describe, expect, it } from 'vitest';
import { loadCoreCatalog, loadRegionPack } from '../catalog/loaders';
import { readFileSync } from 'node:fs';
import {
  accuracy,
  accuracyByCategory,
  computeMetrics,
  confusionMatrix,
  EvalUsageError,
  falseNegatives,
  falsePositives,
  flagRecall,
  HOLDOUT_REFUSAL,
  misclassified,
  parseEvalJsonl,
  quietUrlIntel,
  resolveEvalTarget,
  runEval,
  unavailableAi,
  type EvalOutcome,
} from './index';

const o = (
  id: string,
  expected: EvalOutcome['expected'],
  got: EvalOutcome['got'],
  extra: Partial<EvalOutcome> = {},
): EvalOutcome => ({
  id,
  category: 'message',
  expected,
  got,
  expectedFlags: [],
  firedFlags: [],
  ...extra,
});

const sample: EvalOutcome[] = [
  o('a', 'high', 'high', { expectedFlags: ['x', 'y'], firedFlags: ['x'] }),
  o('b', 'high', 'low', { category: 'job', expectedFlags: ['z'] }),
  o('c', 'high', 'suspicious'),
  o('d', 'suspicious', 'low'),
  o('e', 'suspicious', 'high'),
  o('f', 'low', 'low'),
  o('g', 'low', 'high', { category: 'job' }),
  o('h', 'low', 'suspicious'),
];

describe('metrics', () => {
  it('computes accuracy', () => {
    expect(accuracy(sample)).toEqual({ correct: 2, total: 8, accuracy: 0.25 });
    expect(accuracy([]).accuracy).toBeNull();
  });
  it('computes accuracy per category', () => {
    const by = accuracyByCategory(sample);
    expect(by.job).toEqual({ correct: 0, total: 2, accuracy: 0 });
    expect(by.message?.total).toBe(6);
  });
  it('builds the confusion matrix as expected × got', () => {
    const m = confusionMatrix(sample);
    expect(m.high).toEqual({ low: 1, suspicious: 1, high: 1 });
    expect(m.suspicious).toEqual({ low: 1, suspicious: 0, high: 1 });
    expect(m.low).toEqual({ low: 1, suspicious: 1, high: 1 });
  });
  it('counts false negatives (scam scored low) and false positives separately', () => {
    expect(falseNegatives(sample)).toBe(2); // b, d
    expect(falsePositives(sample)).toBe(2); // g, h
  });
  it('computes expected-flag recall over items that list flags', () => {
    expect(flagRecall(sample)).toEqual({ found: 1, expected: 3, recall: 1 / 3, itemsWithFlags: 2 });
    expect(flagRecall([o('n', 'low', 'low')]).recall).toBeNull();
  });
  it('summarises everything and lists misclassified items', () => {
    const m = computeMetrics(sample);
    expect(m).toMatchObject({
      total: 8,
      falseNegatives: 2,
      falsePositives: 2,
      underWarned: 1,
      overWarned: 1,
    });
    expect(misclassified(sample).map((x) => x.id)).toEqual(['b', 'c', 'd', 'e', 'g', 'h']);
  });
});

describe('parseEvalJsonl', () => {
  const line = JSON.stringify({
    id: 'one',
    category: 'message',
    region: 'gh',
    expected: 'high',
    text: 'hello',
  });
  it('parses valid lines and skips blanks', () => {
    expect(parseEvalJsonl(`${line}\n\n`)).toHaveLength(1);
  });
  it('fails loudly, naming the line, on bad JSON or a bad field', () => {
    expect(() => parseEvalJsonl(`${line}\n{oops`, 'f.jsonl')).toThrow('f.jsonl:2: not valid JSON');
    expect(() =>
      parseEvalJsonl(
        JSON.stringify({ id: 'x', category: 'message', region: 'gh', expected: 'safe', text: 't' }),
        'f',
      ),
    ).toThrow(/f:1: expected/);
  });
  it('rejects duplicate ids and empty files', () => {
    expect(() => parseEvalJsonl(`${line}\n${line}`)).toThrow('duplicate id');
    expect(() => parseEvalJsonl('\n')).toThrow('no items');
  });
});

describe('holdout guard', () => {
  const none = { demo: false, holdout: false };
  it('defaults to dev and supports demo', () => {
    expect(resolveEvalTarget(none)).toMatchObject({ set: 'dev', aggregateOnly: false });
    expect(resolveEvalTarget({ ...none, demo: true })).toMatchObject({
      set: 'demo',
      aggregateOnly: false,
    });
  });
  it('refuses a holdout file without --holdout', () => {
    expect(() => resolveEvalTarget({ ...none, file: 'data/eval/synthetic-holdout.jsonl' })).toThrow(
      HOLDOUT_REFUSAL,
    );
    expect(() => resolveEvalTarget({ ...none, file: 'x/Holdout.jsonl' })).toThrow(EvalUsageError);
  });
  it('allows --holdout, aggregate-only', () => {
    expect(resolveEvalTarget({ ...none, holdout: true })).toMatchObject({
      set: 'holdout',
      file: 'data/eval/synthetic-holdout.jsonl',
      aggregateOnly: true,
    });
  });
  it('rejects conflicting flags', () => {
    expect(() => resolveEvalTarget({ demo: true, holdout: true })).toThrow(EvalUsageError);
    expect(() =>
      resolveEvalTarget({ ...none, holdout: true, file: 'data/eval/synthetic-dev.jsonl' }),
    ).toThrow(EvalUsageError);
  });
});

describe('runEval afterItem', () => {
  it('hands the callback a copy it cannot use to change the stored score', async () => {
    const core = loadCoreCatalog(
      JSON.parse(
        readFileSync(new URL('../../../../data/indicators/core.json', import.meta.url), 'utf8'),
      ),
    );
    if (!core.ok) throw new Error('catalog');
    const item = {
      id: 'cb-1',
      category: 'message' as const,
      region: 'global',
      expected: 'high' as const,
      text: 'Send your OTP now to verify your account.',
      expectedFlags: ['credential-request'],
    };
    const { scored } = await runEval([item], {
      regions: {},
      ai: unavailableAi,
      urlIntel: quietUrlIntel,
      catalog: core.data,
      afterItem: (s) => {
        expect(() => {
          (s.firedFlags as string[]).length = 0;
        }).toThrow();
        expect(() => {
          (s as { degraded: boolean }).degraded = false;
        }).toThrow();
      },
    });
    expect(scored[0]?.firedFlags.length).toBeGreaterThan(0);
    expect(scored[0]?.degraded).toBe(true);
  });
});

describe('runEval images', () => {
  const core = loadCoreCatalog(
    JSON.parse(
      readFileSync(new URL('../../../../data/indicators/core.json', import.meta.url), 'utf8'),
    ),
  );
  const item = {
    id: 'img-1',
    category: 'message' as const,
    region: 'global',
    expected: 'low' as const,
    text: 'see screenshot',
    image: 'real/images/x.png',
  };
  const base = { regions: {}, ai: unavailableAi, urlIntel: quietUrlIntel };

  it('loads the image and passes it to analyze', async () => {
    if (!core.ok) throw new Error('catalog');
    const seen: string[] = [];
    const { scored } = await runEval([item], {
      ...base,
      catalog: core.data,
      loadImage: async (p) => {
        seen.push(p);
        return { mimeType: 'image/png', data: new Uint8Array([1]) };
      },
    });
    expect(seen).toEqual(['real/images/x.png']);
    expect(scored).toHaveLength(1);
  });
  it('refuses to score an image item as text-only', async () => {
    if (!core.ok) throw new Error('catalog');
    await expect(runEval([item], { ...base, catalog: core.data })).rejects.toThrow('no loadImage');
  });
});

describe('runEval: guided answers and expectedClaims (spec _root/0003 AC-13)', () => {
  const region = loadRegionPack(
    JSON.parse(readFileSync(new URL('../../../../data/regions/gh.json', import.meta.url), 'utf8')),
  );
  const core = loadCoreCatalog(
    JSON.parse(
      readFileSync(new URL('../../../../data/indicators/core.json', import.meta.url), 'utf8'),
    ),
  );
  const line = (over: Record<string, unknown>) =>
    parseEvalJsonl(
      JSON.stringify({
        id: 'c1',
        category: 'job',
        region: 'gh',
        expected: 'high',
        text: 'You are shortlisted for the Armed Forces. Pay GH₵350 for your medical and uniform before Friday.',
        ...over,
      }),
    );
  const deps = () => {
    if (!core.ok || !region.ok) throw new Error('data');
    return {
      catalog: core.data,
      regions: { gh: region.data },
      ai: unavailableAi,
      urlIntel: quietUrlIntel,
    };
  };

  it('reads guided and expectedClaims from a line, and rejects an unknown claim kind', () => {
    expect(
      line({ guided: { kind: 'job', organisation: 'X' }, expectedClaims: ['organisation'] }),
    ).toHaveLength(1);
    expect(() => line({ expectedClaims: ['made-up'] })).toThrow();
    expect(() => line({ expectedClaims: [] })).toThrow();
    expect(() => line({ guided: { kind: 'job', bogus: 1 } })).toThrow();
  });

  it('reports no missing claims when every expected kind is produced (guided answers reach analyze)', async () => {
    const { scored } = await runEval(
      line({
        guided: { kind: 'job', organisation: 'Armed Forces' },
        expectedClaims: ['pay-to-work', 'organisation'],
      }),
      deps(),
    );
    expect(scored[0]?.missingClaims).toEqual([]);
  });

  it('lists the expected kinds that were not produced', async () => {
    const { scored } = await runEval(line({ expectedClaims: ['organisation', 'returns'] }), deps());
    expect(scored[0]?.missingClaims).toEqual(['organisation', 'returns']);
  });

  it('leaves missingClaims off for lines with no expectedClaims', async () => {
    const { scored } = await runEval(line({}), deps());
    expect(scored[0]).not.toHaveProperty('missingClaims');
  });
});
