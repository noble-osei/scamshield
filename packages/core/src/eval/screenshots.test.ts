/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCREENSHOT_SAMPLES, sampleText } from '../../scripts/screenshot-samples';
import { loadCoreCatalog, loadRegionPack } from '../catalog/loaders';
import type { ImageTranscriber } from '../types';
import { ImageUnreadableError, TranscriptionFailedError } from '../types';
import {
  assertImageModeForScreenshots,
  fixtureHashes,
  preflightImages,
  sha256Hex,
  boxHit,
  computeMetrics,
  EvalUsageError,
  IMAGE_EVAL_FILES,
  parseEvalJsonl,
  quietUrlIntel,
  resolveEvalTarget,
  runEval,
  unavailableAi,
  type EvalItem,
  type EvalOutcome,
} from './index';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (rel: string): string => readFileSync(join(root, rel), 'utf8');
const dev = parseEvalJsonl(read(IMAGE_EVAL_FILES.dev), IMAGE_EVAL_FILES.dev);
const holdout = parseEvalJsonl(read(IMAGE_EVAL_FILES.holdout), IMAGE_EVAL_FILES.holdout);
const core = loadCoreCatalog(JSON.parse(read('data/indicators/core.json')));
const gh = loadRegionPack(JSON.parse(read('data/regions/gh.json')));
if (!core.ok || !gh.ok) throw new Error('shipped data does not validate');
const indicatorIds = new Set([...core.data.indicators, ...gh.data.indicators].map((i) => i.id));

describe('screenshot fixtures (spec _root/0002 AC-12)', () => {
  const all = [...dev, ...holdout];

  it('are 10 lines, split 7 dev and 3 holdout, with unique ids', () => {
    expect(dev).toHaveLength(7);
    expect(holdout).toHaveLength(3);
    expect(new Set(all.map((i) => i.id)).size).toBe(10);
  });

  it('mix scams and normal messages in both splits that matter', () => {
    expect(dev.some((i) => i.expected === 'low')).toBe(true);
    expect(dev.some((i) => i.expected === 'high')).toBe(true);
    expect(holdout.some((i) => i.expected === 'low')).toBe(true);
    expect(holdout.some((i) => i.expected === 'high')).toBe(true);
  });

  it.each(all.map((i) => [i.id, i] as const))(
    '%s has a real PNG under data/eval/images',
    (_id, item) => {
      expect(item.image).toBe(`images/${item.id}.png`);
      const path = join(root, 'data/eval', item.image ?? '');
      expect(existsSync(path)).toBe(true);
      expect([...readFileSync(path).subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    },
  );

  it.each(all.map((i) => [i.id, i] as const))(
    '%s has valid flags and regions',
    (_id, item: EvalItem) => {
      expect(item.source).toBe('synthetic');
      for (const f of item.expectedFlags ?? []) expect(indicatorIds.has(f)).toBe(true);
      // Every expected flag has exactly one expected region, and nothing else does.
      expect((item.expectedRegions ?? []).map((r) => r.flag).sort()).toEqual(
        [...(item.expectedFlags ?? [])].sort(),
      );
      for (const { region } of item.expectedRegions ?? []) {
        const [x, y, w, h] = region;
        expect(w).toBeGreaterThan(0);
        expect(h).toBeGreaterThan(0);
        expect(x + w).toBeLessThanOrEqual(1);
        expect(y + h).toBeLessThanOrEqual(1);
      }
    },
  );

  it('normal messages expect no flags and no regions', () => {
    for (const i of all.filter((x) => x.expected === 'low')) {
      expect(i.expectedFlags ?? []).toEqual([]);
      expect(i.expectedRegions ?? []).toEqual([]);
    }
  });

  it('match the samples the render script draws (text, labels, split)', () => {
    for (const s of SCREENSHOT_SAMPLES) {
      const line = (s.split === 'dev' ? dev : holdout).find((i) => i.id === s.id);
      expect(line, s.id).toBeDefined();
      expect(line?.text).toBe(sampleText(s));
      expect(line?.expected).toBe(s.expected);
      expect(line?.category).toBe(s.category);
      expect(line?.expectedFlags).toEqual(s.expectedFlags);
    }
  });

  it('contain no real phone numbers (digits are masked)', () => {
    for (const i of all) expect(i.text).not.toMatch(/\b0\d{9}\b/);
  });
});

describe('image eval target and holdout guard (AC-13)', () => {
  const none = { demo: false, holdout: false };

  it('--images picks the screenshot dev set', () => {
    expect(resolveEvalTarget({ ...none, images: true })).toEqual({
      set: 'dev',
      file: IMAGE_EVAL_FILES.dev,
      aggregateOnly: false,
    });
  });

  it('--images --holdout picks the screenshot holdout set, aggregate only', () => {
    expect(resolveEvalTarget({ ...none, images: true, holdout: true })).toEqual({
      set: 'holdout',
      file: IMAGE_EVAL_FILES.holdout,
      aggregateOnly: true,
    });
  });

  it('refuses the screenshot holdout file without --holdout', () => {
    expect(() =>
      resolveEvalTarget({ ...none, images: true, file: IMAGE_EVAL_FILES.holdout }),
    ).toThrow(EvalUsageError);
    expect(() => resolveEvalTarget({ ...none, file: IMAGE_EVAL_FILES.holdout })).toThrow(
      /held-out/,
    );
  });

  it('does not mix --images with --demo', () => {
    expect(() => resolveEvalTarget({ demo: true, holdout: false, images: true })).toThrow(
      EvalUsageError,
    );
  });

  it('the text sets are unchanged without --images', () => {
    expect(resolveEvalTarget(none).file).toBe('data/eval/synthetic-dev.jsonl');
  });
});

describe('boxHit', () => {
  const region: [number, number, number, number] = [0.2, 0.4, 0.5, 0.1];
  it('hits when the predicted centre is inside the region', () => {
    expect(boxHit([0.1, 0.35, 0.7, 0.2], region)).toBe(true); // wider box, same centre area
    expect(boxHit([0.3, 0.42, 0.1, 0.05], region)).toBe(true);
  });
  it('misses when the centre is outside, even if the boxes overlap', () => {
    expect(boxHit([0.6, 0.4, 0.4, 0.1], region)).toBe(false); // centre x = 0.8
    expect(boxHit([0.2, 0.0, 0.5, 0.5], region)).toBe(false); // centre y = 0.25
  });
  it('counts the region edge as inside', () => {
    expect(boxHit([0.7, 0.5, 0, 0], region)).toBe(true);
  });
});

describe('metrics: box hits', () => {
  const out = (boxHits?: boolean[]): EvalOutcome => ({
    id: 'x',
    category: 'message',
    expected: 'high',
    got: 'high',
    expectedFlags: [],
    firedFlags: [],
    ...(boxHits ? { boxHits } : {}),
  });
  it('counts hits over all expected regions', () => {
    expect(computeMetrics([out([true, false]), out([true]), out([])]).boxHits).toEqual({
      correct: 2,
      total: 3,
      accuracy: 2 / 3,
    });
  });
  it('is absent for text-only runs', () => {
    expect(computeMetrics([out()]).boxHits).toBeUndefined();
  });
});

describe('runEval on screenshots (fakes only)', () => {
  const png = { mimeType: 'image/png', data: new Uint8Array([1, 2, 3]) };
  const item = (over: Partial<EvalItem> = {}): EvalItem => ({
    id: 'img-1',
    category: 'message',
    region: 'gh',
    expected: 'high',
    text: 'GROUND TRUTH TEXT',
    image: 'images/img-1.png',
    expectedFlags: ['urgency-pressure'],
    expectedRegions: [{ flag: 'urgency-pressure', region: [0, 0.2, 1, 0.2] }],
    ...over,
  });
  const vision = (text: string, box: [number, number, number, number]): ImageTranscriber => ({
    async transcribe() {
      return { readable: true, segments: [{ text, box }], text };
    },
  });
  const base = {
    catalog: core.data,
    regions: { gh: gh.data },
    ai: unavailableAi,
    urlIntel: quietUrlIntel,
    loadImage: async () => png as { mimeType: string; data: Uint8Array<ArrayBuffer> },
  };

  it('imageOnly sends the image alone: the ground-truth text never reaches the pipeline', async () => {
    let seen: string | undefined;
    const spyAi = {
      async assess(req: { text?: string }): Promise<never> {
        seen = req.text;
        throw new Error('stop');
      },
    };
    await runEval([item()], {
      ...base,
      ai: spyAi,
      vision: vision('Pay the fee within 24 hours or lose it', [0, 0.25, 1, 0.1]),
      imageOnly: true,
    });
    expect(seen).toBe('Pay the fee within 24 hours or lose it');
  });

  it('scores a box hit when a flag has an image box whose centre is in the expected region', async () => {
    const run = await runEval([item()], {
      ...base,
      vision: vision('Pay the fee within 24 hours or lose it', [0, 0.25, 1, 0.1]),
      imageOnly: true,
    });
    expect(run.unscored).toEqual([]);
    expect(run.scored[0]?.firedFlags).toContain('urgency-pressure');
    expect(run.scored[0]?.boxHits).toEqual([true]);
  });

  it('scores a miss when the box is elsewhere', async () => {
    const run = await runEval([item()], {
      ...base,
      vision: vision('Pay the fee within 24 hours or lose it', [0, 0.8, 1, 0.1]),
      imageOnly: true,
    });
    expect(run.scored[0]?.boxHits).toEqual([false]);
  });

  it('reports unreadable and failed screenshots as unscored, not as verdicts', async () => {
    const unreadable: ImageTranscriber = {
      async transcribe() {
        return { readable: false, segments: [], text: '' };
      },
    };
    const failing: ImageTranscriber = {
      async transcribe() {
        throw new Error('429');
      },
    };
    const a = await runEval([item()], { ...base, vision: unreadable, imageOnly: true });
    expect(a.scored).toEqual([]);
    expect(a.unscored).toEqual([{ id: 'img-1', reason: 'unreadable' }]);
    const b = await runEval([item()], { ...base, vision: failing, imageOnly: true });
    expect(b.unscored).toEqual([{ id: 'img-1', reason: 'transcription-failed' }]);
    expect(new ImageUnreadableError()).toBeInstanceOf(Error);
    expect(new TranscriptionFailedError()).toBeInstanceOf(Error);
  });

  it('afterUnscored runs for each refused screenshot and can stop the run', async () => {
    const failing: ImageTranscriber = {
      async transcribe() {
        throw new Error('404');
      },
    };
    const seen: string[] = [];
    await expect(
      runEval([item({ id: 'a' }), item({ id: 'b' })], {
        ...base,
        vision: failing,
        imageOnly: true,
        afterUnscored: (u) => {
          seen.push(u.id);
          throw new Error('fatal model');
        },
      }),
    ).rejects.toThrow('fatal model');
    expect(seen).toEqual(['a']); // the second screenshot never started
  });
});

describe('screenshot records without --images', () => {
  it('are refused: the image would never be read', () => {
    expect(() => assertImageModeForScreenshots(dev, false)).toThrow(EvalUsageError);
    expect(() => assertImageModeForScreenshots(dev, true)).not.toThrow();
  });
  it('leave text-only datasets alone', () => {
    const text = parseEvalJsonl(read('data/eval/synthetic-dev.jsonl'), 'synthetic-dev.jsonl');
    expect(() => assertImageModeForScreenshots(text, false)).not.toThrow();
  });
});

describe('ExpectedRegionSchema bounds', () => {
  const parse = (region: number[]) =>
    parseEvalJsonl(
      JSON.stringify({
        id: 'r1',
        category: 'message',
        region: 'gh',
        expected: 'high',
        text: 'x',
        image: 'images/r1.png',
        expectedRegions: [{ flag: 'urgency-pressure', region }],
      }),
      'r.jsonl',
    );
  it('accepts a region that ends on the image edge', () => {
    expect(() => parse([0.1, 0.2, 0.9, 0.8])).not.toThrow();
  });
  it.each([
    ['zero width', [0.1, 0.1, 0, 0.5]],
    ['zero height', [0.1, 0.1, 0.5, 0]],
    ['past the right edge', [0.75, 0.25, 0.5, 0.5]],
    ['past the bottom edge', [0.25, 0.75, 0.5, 0.5]],
  ])('rejects %s', (_name, region) => {
    expect(() => parse(region)).toThrow();
  });
});

describe('live upload preflight and fixture hashes (T27)', () => {
  const fixtures = fixtureHashes([...dev, ...holdout]);
  const bytesOf = (path: string): Uint8Array =>
    new Uint8Array(readFileSync(join(root, 'data/eval', path)));
  const deps = { fixtures, read: bytesOf, contained: () => true };

  it('every shipped fixture record stores the sha256 of its PNG', () => {
    for (const item of [...dev, ...holdout]) {
      expect(item.imageSha256, item.id).toMatch(/^[0-9a-f]{64}$/);
      expect(sha256Hex(bytesOf(item.image ?? '')), item.id).toBe(item.imageSha256);
    }
  });

  it('accepts the shipped fixtures', () => {
    expect(() => preflightImages(dev, deps)).not.toThrow();
    expect(() => preflightImages(holdout, deps)).not.toThrow();
  });

  it.each([
    ['a path outside data/eval', '../../../etc/hosts.png'],
    ['a real photo path', 'real/images/me.jpg'],
    ['a png under images/ that no fixture line names', 'images/extra.png'],
    ['a backslash spelling of a fixture (a different file on POSIX)', 'images\\shot-dev-001.png'],
    ['a traversal back into a fixture name', 'images/../real/images/shot-dev-001.png'],
  ])('refuses %s with a usage error', (_n, image) => {
    const item = { ...dev[0]!, image };
    expect(() => preflightImages([item], deps)).toThrow(EvalUsageError);
    expect(() => preflightImages([item], deps)).toThrow(/synthetic fixtures/);
  });

  it('refuses a fixture path that resolves outside the images folder (symlink)', () => {
    expect(() => preflightImages(dev, { ...deps, contained: () => false })).toThrow(EvalUsageError);
  });

  it('refuses a PNG whose bytes do not match the stored hash, with a clear message', () => {
    const tampered = (path: string): Uint8Array => {
      const b = bytesOf(path).slice();
      b[b.length - 1] = (b[b.length - 1]! + 1) & 0xff;
      return b;
    };
    expect(() => preflightImages(dev, { ...deps, read: tampered })).toThrow(/stored sha256/);
    expect(() => preflightImages(dev, { ...deps, read: tampered })).toThrow(EvalUsageError);
  });

  it('refuses a record whose own hash disagrees with the PNG', () => {
    const item = { ...dev[0]!, imageSha256: 'f'.repeat(64) };
    expect(() => preflightImages([item], deps)).toThrow(/stored sha256/);
  });

  it('holdout refusals name no item or path', () => {
    const item = { ...holdout[0]!, image: 'real/images/x.jpg' };
    const run = (): void => preflightImages([item], { ...deps, withhold: true });
    expect(run).toThrow(EvalUsageError);
    expect(run).toThrow('A screenshot was refused (details withheld by design).');
  });

  it('a fixture record without a hash is an error', () => {
    const rest = { ...dev[0]! };
    delete rest.imageSha256;
    expect(() => fixtureHashes([rest])).toThrow(/imageSha256/);
  });
});
