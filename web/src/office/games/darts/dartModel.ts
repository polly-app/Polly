// A dart (spec game-room-play, C2): a steel point, a knurled tungsten barrel, a black shaft and two
// crossed purple flights, merged into one geometry with vertex colours so every dart on the floor
// is one instanced draw. Built with its point at the origin and its tail along +z.

import { BufferGeometry, Color, Float32BufferAttribute, LatheGeometry, Shape, ShapeGeometry, Vector2 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { brand } from "../../../shared/brand";

/** The dart's length, point to the flights' end. */
export const DART_LENGTH = 0.126;

const STEEL = new Color("#c9ccd2");
const TUNGSTEN = new Color("#6f7178");
const RING = new Color("#3a3c42");
const SHAFT = new Color("#1d1b22");
const FLIGHT = new Color(brand.purple);

function coloured(g: BufferGeometry, c: Color): BufferGeometry {
  const n = g.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  // One attribute set for the merge.
  const out = g.index ? g.toNonIndexed() : g;
  return out;
}

/** A turned part from (radius, height) points, along +y. */
const lathe = (pts: [number, number][], c: Color) => coloured(new LatheGeometry(pts.map(([r, y]) => new Vector2(r, y)), 10), c);

/** One flight: a kite in the plane of the axis, both sides of it. */
function flight(c: Color): BufferGeometry {
  const s = new Shape();
  s.moveTo(0, 0.09);
  s.lineTo(0.017, 0.101);
  s.lineTo(0.016, 0.122);
  s.lineTo(0, DART_LENGTH);
  s.lineTo(-0.016, 0.122);
  s.lineTo(-0.017, 0.101);
  s.closePath();
  return coloured(new ShapeGeometry(s), c);
}

let made: BufferGeometry | null = null;

/** The dart (shared, made once). */
export function dartGeometry(): BufferGeometry {
  if (made) return made;
  const parts = [
    lathe([[0, 0], [0.0009, 0.004], [0.0011, 0.028]], STEEL),
    lathe([[0.0011, 0.028], [0.0032, 0.031], [0.0036, 0.04], [0.0033, 0.043], [0.0036, 0.046], [0.0033, 0.049], [0.0036, 0.052], [0.0036, 0.066], [0.0026, 0.072]], TUNGSTEN),
    lathe([[0.0026, 0.072], [0.0024, 0.074], [0.0024, 0.076]], RING),
    lathe([[0.0024, 0.076], [0.0021, 0.08], [0.0021, 0.104], [0.0026, 0.106], [0, 0.107]], SHAFT),
    flight(FLIGHT),
    flight(FLIGHT).rotateY(Math.PI / 2),
  ];
  for (const p of parts) {
    p.deleteAttribute("uv");
    if (!p.getAttribute("normal")) p.computeVertexNormals();
  }
  const g = mergeGeometries(parts) as BufferGeometry;
  // Along +y as built; the tail goes to +z.
  g.rotateX(Math.PI / 2);
  g.computeBoundingSphere();
  made = g;
  return g;
}
