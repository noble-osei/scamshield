import { Box2 } from 'three';
import { describe, expect, it } from 'vitest';
import { LOGO_PATH } from '../../brand/logo-path';
import { SHIELD_HEIGHT, createShieldGeometry, pathToShape } from './shield-geometry';

describe('pathToShape', () => {
  it('turns LOGO_PATH into one centred, y-up contour', () => {
    const shape = pathToShape(LOGO_PATH);
    const points = shape.getPoints(12);
    expect(points.length).toBeGreaterThan(20);
    const box = new Box2().setFromPoints(points);
    // LOGO_PATH spans x 4..20 and y 2..22 on a 24 box, centred on 12,12.
    expect(box.min.x).toBeCloseTo(-8, 5);
    expect(box.max.x).toBeCloseTo(8, 5);
    expect(box.min.y).toBeCloseTo(-10, 5);
    expect(box.max.y).toBeCloseTo(10, 5);
    expect(shape.holes).toHaveLength(0);
  });

  it('supports H and V and rejects commands it cannot honour', () => {
    expect(() => pathToShape('M0 0 H4 V4 Z')).not.toThrow();
    expect(() => pathToShape('M0 0 a1 1 0 0 1 2 2')).toThrow(/Unsupported/);
    expect(() => pathToShape('m0 0 l1 1')).toThrow(/Unsupported/);
  });
});

describe('createShieldGeometry', () => {
  it('is centred and normalised to SHIELD_HEIGHT tall', () => {
    const g = createShieldGeometry();
    g.computeBoundingBox();
    const box = g.boundingBox;
    expect(box).not.toBeNull();
    if (!box) return;
    expect(box.max.y - box.min.y).toBeCloseTo(SHIELD_HEIGHT, 4);
    expect((box.max.x + box.min.x) / 2).toBeCloseTo(0, 4);
    expect((box.max.z + box.min.z) / 2).toBeCloseTo(0, 4);
  });
});
