// Hemi-octahedral view mapping for impostor atlases. Pure (no three.js).
//
// A view direction d (from the model centre toward the viewer, d.y >= 0) maps to p in [-1, 1]²:
// with d scaled so |x| + |y| + |z| = 1, p = (x + z, x - z). The atlas holds an N x N grid of
// frames; frame (i, j) is the view from decode(-1 + 2i / (N - 1), -1 + 2j / (N - 1)), so the
// grid's border is the horizon ring and its middle looks down from above.
// The GLSL in ImpostorMesh.ts is a line-by-line copy of these functions.

export type V3 = { x: number; y: number; z: number };

export function hemiOctEncode(d: V3): { x: number; y: number } {
  const y = Math.max(d.y, 0);
  const s = Math.abs(d.x) + y + Math.abs(d.z) || 1;
  const x = d.x / s;
  const z = d.z / s;
  return { x: x + z, y: x - z };
}

export function hemiOctDecode(px: number, py: number): V3 {
  const tx = (px + py) / 2;
  const tz = (px - py) / 2;
  const y = 1 - Math.abs(tx) - Math.abs(tz);
  const l = Math.hypot(tx, y, tz) || 1;
  return { x: tx / l, y: y / l, z: tz / l };
}

/** The view direction of frame (i, j) in an N x N grid. */
export function frameDirection(i: number, j: number, n: number): V3 {
  return hemiOctDecode(-1 + (2 * i) / (n - 1), -1 + (2 * j) / (n - 1));
}

/** The up vector a frame camera uses (world up unless the view is straight down). */
export function frameUp(d: V3): V3 {
  return Math.abs(d.y) > 0.999 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
}
