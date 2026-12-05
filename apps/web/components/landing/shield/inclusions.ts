/**
 * Faint accent streaks embedded in the glass (they refract like inclusions in ice). Positions are
 * in the shield's local frame (world units). Every endpoint must stay inside the silhouette with
 * a margin and well within the extrusion depth, so no streak is visible outside the glass at any
 * rotation (idle spin, pointer tilt, scroll exit). `inclusions.test.ts` enforces that.
 */
export type Streak = { x: number; y: number; angle: number; len: number; z: number };

/** Box thickness (x) and depth (z) of every streak, world units. */
export const STREAK_WIDTH = 0.022;
export const STREAK_DEPTH = 0.02;
/** Accent intensity multiplier: ~60% so they read as faint flaws, not beams. */
export const STREAK_INTENSITY = 0.6;

export const STREAKS: readonly Streak[] = [
  { x: -0.15, y: 0.65, angle: 0.72, len: 0.7, z: 0.02 },
  { x: 0.4, y: 0.75, angle: -0.5, len: 0.4, z: -0.03 },
  { x: -0.6, y: 0.4, angle: 0.15, len: 0.3, z: 0.03 },
];

/** The two end points of a streak's centre line, plus its side offset for the thickness. */
export function streakEnds(st: Streak): [number, number][] {
  const dx = -Math.sin(st.angle) * (st.len / 2);
  const dy = Math.cos(st.angle) * (st.len / 2);
  return [
    [st.x + dx, st.y + dy],
    [st.x - dx, st.y - dy],
  ];
}
