import type { Flag } from '@scamshield/core';
import { describe, expect, it } from 'vitest';
import { boxToPercent, buildMarks, groupLabel, groupMarks } from './marks';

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

describe('groupMarks (P3 demo fix: marks on the same box)', () => {
  const marksFor = (flags: Flag[]) =>
    buildMarks(flags.map((f, i) => ({ flag: f, index: i }))).marks;

  it('the production case: two flags with the same box give one mark labelled "2, 3"', () => {
    const marks = marksFor([
      flag('Other', [img([0.05, 0.05, 0.2, 0.1])]),
      flag('Asks for a code', [img([0.1, 0.4, 0.8, 0.12])]),
      flag('Pressure to act fast', [img([0.1, 0.4, 0.8, 0.12])]),
    ]);
    const groups = groupMarks(marks);
    expect(groups).toHaveLength(2);
    expect(groups[1]).toMatchObject({
      ns: [2, 3],
      flagIndexes: [1, 2],
      titles: ['Asks for a code', 'Pressure to act fast'],
    });
    expect(groupLabel(groups[1]!)).toBe('Marks 2, 3: Asks for a code, Pressure to act fast');
    expect(groupLabel(groups[0]!)).toBe('Mark 1: Other');
  });

  it('merges near-identical boxes: every edge within 0.02', () => {
    const marks = marksFor([
      flag('A', [img([0.1, 0.4, 0.8, 0.12])]),
      flag('B', [img([0.115, 0.415, 0.78, 0.11])]),
    ]);
    expect(groupMarks(marks).map((g) => g.ns)).toEqual([[1, 2]]);
  });

  it('merges boxes by overlap: intersection over union of 0.9 or more', () => {
    const marks = marksFor([
      flag('A', [img([0.05, 0.05, 0.9, 0.9])]),
      // Edges are 0.022 off (over the edge limit) but the overlap is about 0.905.
      flag('B', [img([0.072, 0.072, 0.856, 0.856])]),
    ]);
    expect(groupMarks(marks).map((g) => g.ns)).toEqual([[1, 2]]);
  });

  it('keeps distinct boxes separate, including boxes that only touch', () => {
    const marks = marksFor([
      flag('A', [img([0.1, 0.1, 0.3, 0.1])]),
      flag('B', [img([0.1, 0.25, 0.3, 0.1])]),
      flag('C', [img([0.4, 0.1, 0.3, 0.1])]),
    ]);
    expect(groupMarks(marks).map((g) => g.ns)).toEqual([[1], [2], [3]]);
  });

  it('lists a flag once when its own two boxes coincide', () => {
    const marks = marksFor([flag('A', [img([0.1, 0.1, 0.3, 0.1]), img([0.1, 0.1, 0.3, 0.1])])]);
    const [g] = groupMarks(marks);
    expect(g).toMatchObject({ ns: [1, 2], flagIndexes: [0], titles: ['A'] });
  });
});
