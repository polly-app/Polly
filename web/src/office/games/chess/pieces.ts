// The chess set (spec game-room-play, C1): a classic Staunton set turned from profiles. Pawn, rook,
// bishop, queen and king are LatheGeometry; the rook's crenels, the bishop's mitre cut and the
// queen's coronet are pressed into the turned surface; the king carries a cross; the knight is an
// extruded side profile with a bevel on a turned base. One geometry per type (merged, standing on
// y = 0, the knight facing +z), built once and shared by every table.
//
// Sizes suit the 55 mm squares: the king 86 mm tall on a 41 mm base.

import { BoxGeometry, type BufferGeometry, ExtrudeGeometry, LatheGeometry, Shape, Vector2 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { PieceType } from "./boardMath";

const MM = 0.001;
const SEGMENTS = 32;

/** A profile in millimetres ([radius, height] from the foot up), turned. */
function lathe(points: [number, number][]): LatheGeometry {
  return new LatheGeometry(
    points.map(([r, y]) => new Vector2(Math.max(0, r) * MM, y * MM)),
    SEGMENTS,
  );
}

/** Points round an arc (degrees, 0 is out along +r), for heads and balls. */
function arc(cy: number, radius: number, from: number, to: number, steps: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    out.push([Math.cos(a) * radius, cy + Math.sin(a) * radius]);
  }
  return out;
}

/** The common foot: a wide base, a bead and a cove. */
const foot = (r: number): [number, number][] => [
  [0, 0],
  [r, 0],
  [r, 3],
  [r - 1.6, 4.6],
  [r - 1.2, 6.4],
  [r - 3.6, 8.4],
];

/** Moves vertices of a turned surface (indexed), then smooths its normals again. */
function press(g: LatheGeometry, f: (x: number, y: number, z: number) => [number, number, number] | null): BufferGeometry {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const out = f(p.getX(i), p.getY(i), p.getZ(i));
    if (out) p.setXYZ(i, out[0], out[1], out[2]);
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

function pawn(): BufferGeometry {
  return lathe([...foot(15), [7.5, 14], [5.6, 23], [9.4, 25], [9.4, 26.6], [5.2, 28.4], ...arc(35, 7.6, -62, 90, 12)]);
}

function rook(): BufferGeometry {
  const top = 50;
  const g = lathe([...foot(17), [11.6, 12], [10.2, 30], [12.6, 35], [13.4, 37], [13.4, top], [13.4, top], [9.6, top], [9.6, top - 3.6], [0, top - 3.6]]);
  // Four crenels: the rim between the merlons drops 4.5 mm.
  return press(g, (x, y, z) => {
    if (y < (top - 3) * MM) return null;
    const a = Math.atan2(z, x) + Math.PI;
    const k = (a / (Math.PI / 2)) % 1;
    return k > 0.2 && k < 0.48 ? [x, y - 4.5 * MM, z] : null;
  });
}

function bishop(): BufferGeometry {
  const g = lathe([...foot(15.6), [8, 14], [5.8, 34], [10, 36], [10, 38], [5.6, 40], ...arc(49, 9.4, -70, 64, 14), [2.2, 59.6], [3.4, 61], ...arc(63.4, 2.8, -40, 90, 6)]);
  // The mitre cut: a slanted groove through one side of the mitre.
  const n: [number, number] = [Math.SQRT1_2, Math.SQRT1_2]; // the cut plane's normal in (x, y), 45 degrees
  return press(g, (x, y, z) => {
    if (y < 44 * MM || y > 58 * MM || x < 0) return null;
    const d = (x - 0) * n[0] + (y - 52 * MM) * n[1];
    if (Math.abs(d) > 1.1 * MM) return null;
    const r = Math.hypot(x, z);
    const k = Math.max(0.15, (r - 5.5 * MM) / r);
    return [x * k, y, z * k];
  });
}

function queen(): BufferGeometry {
  const crown = 70;
  const g = lathe([...foot(17.4), [9, 15], [6.4, 44], [11, 46.6], [11, 48.4], [6.8, 50.6], [8.2, 60], [12.2, 67], [12.6, crown], [10.4, crown], [8, crown - 2.4], [0, crown - 2.4]]);
  // The coronet: eight points round the rim.
  const pressed = press(g, (x, y, z) => {
    if (y < (crown - 1) * MM) return null;
    const a = Math.atan2(z, x);
    const peak = Math.pow(Math.abs(Math.cos(a * 4)), 3);
    return [x, y + peak * 3.6 * MM, z];
  });
  const ball = lathe(arc(crown + 1.8, 3.6, -90, 90, 10));
  return mergeGeometries([pressed.toNonIndexed(), ball.toNonIndexed()])!;
}

function king(): BufferGeometry {
  const body = lathe([...foot(18.2), [9.4, 15], [6.8, 48], [11.6, 50.8], [11.6, 52.6], [7, 55], [8.6, 64], [12, 70.4], [12, 72], [6.4, 73.4], [5, 75], [0, 75]]);
  const upright = new BoxGeometry(3.6 * MM, 12 * MM, 3.6 * MM).translate(0, 80.4 * MM, 0);
  const bar = new BoxGeometry(9.6 * MM, 3.4 * MM, 3.6 * MM).translate(0, 81.4 * MM, 0);
  return mergeGeometries([body.toNonIndexed(), upright.toNonIndexed(), bar.toNonIndexed()])!;
}

function knight(): BufferGeometry {
  const base = lathe([...foot(16.4), [11.6, 10.6], [0, 10.6]]);
  // The horse's head and neck in side view (x forward, y up), millimetres.
  const outline: [number, number][] = [
    [-10, 10],
    [9.5, 10],
    [10.5, 14],
    [8, 20],
    [11, 25],
    [16.5, 29],
    [19.5, 32.5],
    [19, 36.5],
    [15, 38.5],
    [10.5, 39],
    [8.5, 42.5],
    [6, 47],
    [3.5, 51.5],
    [1.5, 49],
    [-1.5, 53],
    [-4.5, 49.5],
    [-8.5, 45],
    [-11.5, 38],
    [-12.5, 30],
    [-12, 21],
    [-11, 14],
  ];
  const shape = new Shape(outline.map(([x, y]) => new Vector2(x * MM, y * MM)));
  const depth = 8 * MM;
  const head = new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 1.6 * MM, bevelSize: 1.4 * MM, bevelSegments: 3, curveSegments: 6 });
  // Centre the slab on the piece's axis and turn its nose (+x) to face +z.
  head.translate(0, 0, -depth / 2);
  head.rotateY(-Math.PI / 2);
  head.computeVertexNormals();
  return mergeGeometries([base.toNonIndexed(), head.toNonIndexed()])!;
}

let made: Record<PieceType, BufferGeometry> | null = null;

/** One geometry per piece type (non-indexed, merged), built once. */
export function pieceGeometries(): Record<PieceType, BufferGeometry> {
  if (!made) {
    const one = (g: BufferGeometry) => (g.index ? g.toNonIndexed() : g);
    made = { p: one(pawn()), r: one(rook()), b: one(bishop()), q: one(queen()), k: one(king()), n: one(knight()) };
    for (const g of Object.values(made)) {
      g.deleteAttribute("uv");
      g.computeBoundingSphere();
    }
  }
  return made;
}

/** Each piece's height, for lifting and the hop. */
export const PIECE_HEIGHT: Record<PieceType, number> = { p: 0.0434, r: 0.05, b: 0.0662, q: 0.0754, k: 0.0866, n: 0.055 };
