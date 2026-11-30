// Pure helpers for the hook's scene tools (sceneInfo.ts, drawTop.ts, debugViews.ts): name
// matching, short paths, floors from heights, boxes. No three.js, no stores, for tests.

/**
 * A name test from what the tools pass: "/re/flags" is a regex, anything else a case-insensitive
 * substring. A bad regex throws the words for it.
 */
export function nameMatcher(q: string): (name: string) => boolean {
  const m = /^\/(.+)\/([a-z]*)$/.exec(q);
  if (m) {
    let re: RegExp;
    try {
      re = new RegExp(m[1], m[2]);
    } catch (e) {
      throw new Error(`name ${q} is not a valid regex: ${(e as Error).message}`);
    }
    return (name) => re.test(name);
  }
  const lower = q.toLowerCase();
  return (name) => name.toLowerCase().includes(lower);
}

/**
 * The last `keep` names of a chain (root first), joined with "/". Unnamed links are skipped, so a
 * GLB's anonymous wrappers do not fill the path; a cut start shows as "…/".
 */
export function shortPath(names: readonly string[], keep = 4): string {
  const named = names.filter((n) => n.length > 0);
  if (named.length <= keep) return named.join("/");
  return `…/${named.slice(-keep).join("/")}`;
}

/**
 * The level whose floor surface is the highest at or below `y` (with 5 cm of slack for things
 * that sit just under their floor's skin). `floors` is [level, floorY] in any order. Null below
 * every floor.
 */
export function levelAt(y: number, floors: ReadonlyArray<readonly [number, number]>): number | null {
  let best: [number, number] | null = null;
  for (const [level, fy] of floors) if (fy <= y + 0.05 && (!best || fy > best[1])) best = [level, fy];
  return best ? best[0] : null;
}

/** Normalized device coordinates of a CSS pixel inside a rect (y up, as three's Raycaster wants). */
export function ndcOf(x: number, y: number, rect: { left: number; top: number; width: number; height: number }): [number, number] {
  return [((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1];
}

/**
 * The world-axis half extents of a box turned about y by `yaw` (a three.js rotation.y), half
 * sizes hx, hz in its own frame.
 */
export function yawBoxExtent(hx: number, hz: number, yaw: number): [number, number] {
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  return [c * hx + s * hz, s * hx + c * hz];
}

export type Aabb = { min: [number, number, number]; max: [number, number, number] };

/** Whether two world boxes overlap (touching counts). */
export const aabbOverlap = (a: Aabb, b: Aabb): boolean =>
  a.min[0] <= b.max[0] && a.max[0] >= b.min[0] && a.min[1] <= b.max[1] && a.max[1] >= b.min[1] && a.min[2] <= b.max[2] && a.max[2] >= b.min[2];

/**
 * Distance from a point to a box (0 inside). With `y` null the distance is on the ground plane
 * only (x and z), for "near" queries that give no height.
 */
export function distanceToBox(x: number, y: number | null, z: number, b: Aabb): number {
  const dx = Math.max(b.min[0] - x, 0, x - b.max[0]);
  const dz = Math.max(b.min[2] - z, 0, z - b.max[2]);
  const dy = y === null ? 0 : Math.max(b.min[1] - y, 0, y - b.max[1]);
  return Math.hypot(dx, dy, dz);
}

/** Rounds to `d` digits (2: centimetres for metres). */
export const round = (n: number, d = 2): number => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};
