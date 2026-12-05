import { ExtrudeGeometry, Shape, Vector2 } from 'three';
import { LOGO_PATH } from '../../brand/logo-path';

const SVG_CENTER = 12; // LOGO_PATH lives on a 24x24 viewBox

/**
 * Minimal absolute-path parser (M L H V C Z), enough for LOGO_PATH. Output is centred on
 * the origin with y flipped (SVG y is down, three.js y is up). Throws on anything else
 * so a future logo edit that adds relative/arc commands fails loudly instead of warping.
 */
export function pathToShape(d: string): Shape {
  const shape = new Shape();
  let x = 0;
  let y = 0;
  const px = (v: number) => v - SVG_CENTER;
  const py = (v: number) => SVG_CENTER - v;

  for (const [, cmd = '', args = ''] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = args.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
    switch (cmd) {
      case 'M':
        [x = 0, y = 0] = n;
        shape.moveTo(px(x), py(y));
        break;
      case 'L':
        [x = 0, y = 0] = n;
        shape.lineTo(px(x), py(y));
        break;
      case 'H':
        [x = 0] = n;
        shape.lineTo(px(x), py(y));
        break;
      case 'V':
        [y = 0] = n;
        shape.lineTo(px(x), py(y));
        break;
      case 'C': {
        const [x1 = 0, y1 = 0, x2 = 0, y2 = 0, ex = 0, ey = 0] = n;
        shape.bezierCurveTo(px(x1), py(y1), px(x2), py(y2), px(ex), py(ey));
        x = ex;
        y = ey;
        break;
      }
      case 'Z':
        shape.closePath();
        break;
      default:
        throw new Error(`Unsupported SVG path command "${cmd}" in LOGO_PATH`);
    }
  }
  return shape;
}

/** World-units height of the finished shield (before the scene scales/places it). */
export const SHIELD_HEIGHT = 2.6;

const EXTRUDE = {
  depth: 2.6,
  bevelEnabled: true,
  bevelThickness: 0.7,
  bevelSize: 0.55,
  bevelOffset: -0.25,
  bevelSegments: 8,
  curveSegments: 40,
};

function build() {
  const geometry = new ExtrudeGeometry(pathToShape(LOGO_PATH), EXTRUDE);
  geometry.center();
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const height = box ? box.max.y - box.min.y : SHIELD_HEIGHT;
  const scale = SHIELD_HEIGHT / height;
  geometry.scale(scale, scale, scale);
  return { geometry, scale };
}

export function createShieldGeometry(): ExtrudeGeometry {
  return build().geometry;
}

/**
 * The shield's silhouette in world units (the un-bevelled outline, which is inside the widest
 * cross-section, so it is a conservative container) and its half-depth including the bevel.
 * Used to keep inclusions fully inside the glass at every rotation.
 */
export function shieldOutline(): { points: Vector2[]; halfDepth: number } {
  const { geometry, scale } = build();
  const points = pathToShape(LOGO_PATH)
    .getPoints(24)
    .map((p) => new Vector2(p.x * scale, p.y * scale));
  geometry.computeBoundingBox();
  const halfDepth = geometry.boundingBox ? geometry.boundingBox.max.z : 0;
  return { points, halfDepth };
}
