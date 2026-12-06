import type { Flag } from '@scamshield/core';
import { describe, expect, it } from 'vitest';
import { boxToPercent, buildMarks } from './marks';

const flag = (title: string, evidence: Flag['evidence']): Flag => ({
  indicatorId: 'x',
  title,
  why: 'why',
  severity: 'high',
  source: 'ai',
  evidence,
});
const img = (box?: [number, number, number, number]) =>
  ({ kind: 'image', description: 'd', ...(box ? { box } : {}) }) as const;

describe('boxToPercent (AC-9)', () => {
  it('turns a 0..1 box into percentages', () => {
    expect(boxToPercent([0.1, 0.25, 0.5, 0.125])).toEqual({
      left: '10%',
      top: '25%',
      width: '50%',
      height: '12.5%',
    });
  });
  it('keeps a box inside the image', () => {
    expect(boxToPercent([0.8, 0.9, 0.5, 0.5])).toEqual({
      left: '80%',
      top: '90%',
      width: '20%',
      height: '10%',
    });
    expect(boxToPercent([-1, 2, 3, 3])).toEqual({
      left: '0%',
      top: '100%',
      width: '100%',
      height: '0%',
    });
  });
  it('rounds to two decimals', () => {
    expect(boxToPercent([1 / 3, 0, 1 / 3, 1]).left).toBe('33.33%');
  });
});

describe('buildMarks (AC-10)', () => {
  it('numbers boxes in render order and skips evidence without a box', () => {
    const a = flag('A', [img([0, 0, 0.1, 0.1]), img()]);
    const b = flag('B', [{ kind: 'text', quote: 'q', start: 0, end: 1 }]);
    const c = flag('C', [img([0.5, 0.5, 0.2, 0.2]), img([0.6, 0.1, 0.1, 0.1])]);
    // Render order is C, A, B (not array order).
    const { marks, byFlag } = buildMarks([
      { flag: c, index: 2 },
      { flag: a, index: 0 },
      { flag: b, index: 1 },
    ]);
    expect(marks.map((m) => [m.n, m.flagIndex, m.title])).toEqual([
      [1, 2, 'C'],
      [2, 2, 'C'],
      [3, 0, 'A'],
    ]);
    expect(byFlag.get(2)).toEqual([1, 2]);
    expect(byFlag.get(0)).toEqual([3]);
    expect(byFlag.has(1)).toBe(false);
  });
});
