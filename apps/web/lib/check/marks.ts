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

/** One drawn box: marks whose boxes are the same (or nearly) share it. */
export type MarkGroup = {
  /** Every mark number in the group, ascending: the label reads "2, 3". */
  ns: number[];
  /** The flags behind the group, first one first, without repeats. */
  flagIndexes: number[];
  titles: string[];
  box: Box;
};

/** Each edge within this much of the other's (0..1 of the image). */
const EDGE_TOLERANCE = 0.02;
const IOU_THRESHOLD = 0.9;

function iou(a: Box, b: Box): number {
  const ix = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const union = a[2] * a[3] + b[2] * b[3] - inter;
  return union > 0 ? inter / union : 0;
}

/** True when two boxes are the same, or so close that drawing both would hide one. */
export function sameBox(a: Box, b: Box): boolean {
  const edges =
    Math.abs(a[0] - b[0]) <= EDGE_TOLERANCE &&
    Math.abs(a[1] - b[1]) <= EDGE_TOLERANCE &&
    Math.abs(a[0] + a[2] - (b[0] + b[2])) <= EDGE_TOLERANCE &&
    Math.abs(a[1] + a[3] - (b[1] + b[3])) <= EDGE_TOLERANCE;
  return edges || iou(a, b) >= IOU_THRESHOLD;
}

/**
 * Groups marks that sit on the same box. The model often gives two flags the same line, and drawing
 * both would stack one mark on the other, hiding a number. Each mark keeps its own number (the
 * flag cards still list it); the group draws once and shows all of them. A box is compared with
 * the first box of a group, so a chain of slowly shifting boxes doesn't merge into one.
 */
export function groupMarks(marks: readonly Mark[]): MarkGroup[] {
  const groups: MarkGroup[] = [];
  for (const m of marks) {
    const g = groups.find((x) => sameBox(x.box, m.box));
    if (!g) {
      groups.push({ ns: [m.n], flagIndexes: [m.flagIndex], titles: [m.title], box: m.box });
      continue;
    }
    g.ns.push(m.n);
    if (!g.flagIndexes.includes(m.flagIndex)) {
      g.flagIndexes.push(m.flagIndex);
      g.titles.push(m.title);
    }
  }
  return groups;
}

/** "Mark 1: Title" for one mark, "Marks 2, 3: Title A, Title B" for a group. */
export function groupLabel(g: MarkGroup): string {
  return `${g.ns.length > 1 ? 'Marks' : 'Mark'} ${g.ns.join(', ')}: ${g.titles.join(', ')}`;
}
