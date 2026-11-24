// The bowling pin and ball (spec game-room-play, C2), built in code. The pin is turned from a real
// ten-pin profile (15 in tall, 4.77 in at the belly, a slim neck and a round head) scaled to the
// shared `LANE.pinHeight`, gloss white with two red neck stripes as vertex colours, its origin at
// the base. The ball is an 8.5 in sphere; its thumb and two finger holes are a second small
// geometry drawn in a dark colour.

import { BufferAttribute, CylinderGeometry, type BufferGeometry, Color, LatheGeometry, Matrix4, Quaternion, SphereGeometry, Vector2, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LANE } from "../../../shared/net/games/bowling/lane";

/** The profile in inches: [radius, height]. */
const PROFILE_IN: [number, number][] = [
  [0, 0],
  [0.95, 0],
  [1.05, 0.15],
  [1.55, 1.0],
  [2.05, 2.3],
  [2.33, 3.8],
  [2.383, 4.5],
  [2.33, 5.4],
  [2.1, 6.6],
  [1.7, 7.9],
  [1.3, 9.0],
  [1.05, 9.8],
  [0.92, 10.5],
  [0.9, 10.9],
  [0.98, 11.6],
  [1.15, 12.4],
  [1.27, 13.3],
  [1.24, 13.9],
  [1.05, 14.45],
  [0.7, 14.85],
  [0.3, 14.98],
  [0, 15],
];

/** The two red stripes round the neck, in inches of height. */
const STRIPES_IN: [number, number][] = [
  [9.25, 9.6],
  [10.0, 10.35],
];

export const PIN_WHITE = new Color("#f7f6f2");
export const PIN_RED = new Color("#c8212b");

/** Radius of the profile at a height (inches), by linear steps between its points. */
function radiusAt(h: number): number {
  for (let i = 1; i < PROFILE_IN.length; i++) {
    const [r0, h0] = PROFILE_IN[i - 1];
    const [r1, h1] = PROFILE_IN[i];
    if (h >= h0 && h <= h1) return h1 === h0 ? r1 : r0 + ((r1 - r0) * (h - h0)) / (h1 - h0);
  }
  return 0;
}

/** The pin's geometry: a lathe with vertex colours (white, two red stripes). */
export function pinGeometry(segments = 20): BufferGeometry {
  const scale = LANE.pinHeight / 15;
  // The profile with a white and a red point at each stripe edge, so the bands are sharp.
  const pts: { r: number; h: number; red: boolean }[] = [];
  const edges = STRIPES_IN.flat();
  const all = [...PROFILE_IN.map(([r, h]) => ({ r, h })), ...edges.map((h) => ({ r: radiusAt(h), h }))].sort((a, b) => a.h - b.h || a.r - b.r);
  const inStripe = (h: number) => STRIPES_IN.some(([a, b]) => h > a + 1e-6 && h < b - 1e-6);
  for (const p of all) {
    const edge = edges.find((e) => Math.abs(e - p.h) < 1e-6);
    if (edge === undefined) pts.push({ ...p, red: inStripe(p.h) });
    else {
      const startsStripe = STRIPES_IN.some(([a]) => Math.abs(a - edge) < 1e-6);
      // Below a stripe's start: white then red; at its end: red then white.
      pts.push({ ...p, red: !startsStripe });
      pts.push({ ...p, red: startsStripe });
    }
  }
  const g = new LatheGeometry(
    pts.map((p) => new Vector2(p.r * scale, p.h * scale)),
    segments,
  );
  const n = pts.length;
  const count = g.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) {
    const c = pts[v % n].red ? PIN_RED : PIN_WHITE;
    colours.set([c.r, c.g, c.b], v * 3);
  }
  g.setAttribute("color", new BufferAttribute(colours, 3));
  g.computeVertexNormals();
  return g;
}

/** The ball's sphere, centred on its origin. */
export const ballGeometry = (): BufferGeometry => new SphereGeometry(LANE.ballRadius, 28, 18);

/** The thumb and two finger holes, as dark discs a hair inside the ball's surface. */
export function holesGeometry(): BufferGeometry {
  const R = LANE.ballRadius;
  const up = new Vector3(0, 1, 0);
  const dirs = [new Vector3(0, 0.7, 0.71), new Vector3(-0.2, 0.93, 0.31), new Vector3(0.2, 0.93, 0.31)].map((v) => v.normalize());
  const parts = dirs.map((n, k) => {
    const r = k === 0 ? 0.0125 : 0.0105;
    const g = new CylinderGeometry(r, r, 0.004, 12, 1).applyMatrix4(new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(up, n)));
    return g.translate(n.x * (R - 0.0012), n.y * (R - 0.0012), n.z * (R - 0.0012));
  });
  return mergeGeometries(parts)!;
}
