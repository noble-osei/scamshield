import { Vector2 } from 'three';
import { describe, expect, it } from 'vitest';
import { shieldOutline } from './shield-geometry';
import { STREAKS, STREAK_DEPTH, STREAK_WIDTH, streakEnds } from './inclusions';

/** Ray-casting point-in-polygon. */
function inside(p: Vector2, poly: Vector2[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Distance from p to the closest edge of the polygon. */
function edgeDistance(p: Vector2, poly: Vector2[]): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    const ab = b.clone().sub(a);
    if (ab.lengthSq() === 0) continue; // duplicate outline point
    const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq()));
    best = Math.min(best, p.distanceTo(a.clone().add(ab.multiplyScalar(t))));
  }
  return best;
}

const MARGIN = 0.1; // world units between a streak and the silhouette edge

describe('glass inclusions', () => {
  const { points, halfDepth } = shieldOutline();

  it('keeps every streak (ends, midpoint, thickness) inside the silhouette with a margin', () => {
    for (const st of STREAKS) {
      const [a, b] = streakEnds(st).map(([x, y]) => new Vector2(x, y)) as [Vector2, Vector2];
      const samples = [0, 0.25, 0.5, 0.75, 1].map((t) => a.clone().lerp(b, t));
      for (const p of samples) {
        expect(inside(p, points), `streak ${JSON.stringify(st)} at ${p.x},${p.y}`).toBe(true);
        expect(edgeDistance(p, points) - STREAK_WIDTH / 2).toBeGreaterThanOrEqual(MARGIN);
      }
    }
  });

  it('keeps every streak well inside the extrusion depth', () => {
    for (const st of STREAKS) {
      expect(Math.abs(st.z) + STREAK_DEPTH / 2).toBeLessThan(halfDepth * 0.5);
    }
  });

  it('uses a real outline (with the check-shaped slot), so containment is rotation-proof', () => {
    // A point inside the extruded solid projects inside the solid's silhouette under any rotation,
    // so containing the streaks in the outline (and inside the depth) covers spin, tilt and exit.
    expect(points.length).toBeGreaterThan(20);
    expect(inside(new Vector2(0, 0), points)).toBe(true);
    expect(inside(new Vector2(0, 5), points)).toBe(false);
  });
});
