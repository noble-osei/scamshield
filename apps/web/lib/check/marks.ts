import type { Flag } from '@scamshield/core';

export type Box = readonly [number, number, number, number];

export type Mark = {
  /** 1, 2, 3 … in the order the flags render. */
  n: number;
  flagIndex: number;
  title: string;
  box: Box;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round = (v: number) => Math.round(v * 10_000) / 100;

/** `[x, y, w, h]` in 0..1 → CSS percentages, clamped so a box never spills outside the image. */
export function boxToPercent(box: Box): {
  left: string;
  top: string;
  width: string;
  height: string;
} {
  const x = clamp01(box[0]);
  const y = clamp01(box[1]);
  const w = Math.min(clamp01(box[2]), 1 - x);
  const h = Math.min(clamp01(box[3]), 1 - y);
  return {
    left: `${round(x)}%`,
    top: `${round(y)}%`,
    width: `${round(w)}%`,
    height: `${round(h)}%`,
  };
}

/**
 * Numbers each image evidence box, in the order flags render and then evidence order. Evidence
 * without a `box` gets no mark (spec web/0003: a box is drawn only for evidence that has one).
 */
export function buildMarks(ordered: ReadonlyArray<{ flag: Flag; index: number }>): {
  marks: Mark[];
  byFlag: Map<number, number[]>;
} {
  const marks: Mark[] = [];
  const byFlag = new Map<number, number[]>();
  for (const { flag, index } of ordered) {
    for (const e of flag.evidence) {
      if (e.kind !== 'image' || !e.box) continue;
      const n = marks.length + 1;
      marks.push({ n, flagIndex: index, title: flag.title, box: e.box });
      byFlag.set(index, [...(byFlag.get(index) ?? []), n]);
    }
  }
  return { marks, byFlag };
}
