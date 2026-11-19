// Collision against the real building geometry: walls, vestibules, canopies, columns, planters.
//
// Static meshes register here; each gets a bounding volume hierarchy over its world-space
// triangles, built off the hot path by the collider queue (colliderQueue.ts): in the Loading_State
// or in background tasks outside requestAnimationFrame, never inside a query. Until a collider's
// BVH exists, queries answer from its world box (conservative: never farther than the true hit)
// and move it to the front of the queue. Rays then cost microseconds instead of testing every
// triangle, which is what the follow camera and the player's walls need every frame.
import type { Mesh } from "three";
import { boxEnter, type Bvh, raycastBvh } from "./bvhBuild";
import { cancel, enqueue, isBuilt, prioritize } from "./colliderQueue";

type Collider = {
  mesh: Mesh;
  /** World bounding box: cheap rejection, and the answer until the BVH is built. */
  box: [number, number, number, number, number, number];
  bvh: Bvh | null;
};

const colliders: Collider[] = [];
function worldTriangles(mesh: Mesh): Float32Array {
  mesh.updateWorldMatrix(true, false);
  const g = mesh.geometry;
  const pos = g.getAttribute("position");
  const index = g.getIndex();
  const count = index ? index.count : pos.count;
  const out = new Float32Array(count * 3);
  const e = mesh.matrixWorld.elements;
  for (let i = 0; i < count; i++) {
    const v = index ? index.getX(i) : i;
    const x = pos.getX(v);
    const y = pos.getY(v);
    const z = pos.getZ(v);
    out[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  return out;
}

/**
 * Adds a static mesh to the collision world and queues its BVH build. `group` tags it (for
 * example a floor key) so `groupBuilt` / `whenGroupBuilt` in colliderQueue.ts can report when a
 * group is ready. Returns a function that removes it.
 */
export function addCollider(mesh: Mesh, opts: { group?: string; priority?: "high" | "normal" } = {}): () => void {
  mesh.updateWorldMatrix(true, false);
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const b = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
  const c: Collider = { mesh, box: [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z], bvh: null };
  colliders.push(c);
  enqueue(
    mesh,
    {
      triangles: () => worldTriangles(mesh),
      done: (bvh) => {
        c.bvh = bvh;
        if (import.meta.env.DEV) console.debug(`[colliders] indexed ${bvh.tris.length / 9} triangles`);
      },
      group: opts.group,
    },
    opts.priority,
  );
  return () => {
    const i = colliders.indexOf(c);
    if (i >= 0) colliders.splice(i, 1);
    cancel(mesh);
  };
}

/** Whether the mesh's BVH is built (queries use its box until then). */
export const colliderBuilt = (mesh: Mesh) => isBuilt(mesh);

/**
 * An open doorway in a static mesh: hits inside it do not count while `open` is over a half (a
 * department tower's doorway opens with its lobby glass, which the shader stops drawing there).
 * A box in a lot's frame: centre (x, z), turned by `ry`, local x0..x1 and z0..z1, heights over `y`.
 */
export type ColliderHole = { x: number; z: number; ry: number; x0: number; x1: number; z0: number; z1: number; y0: number; y1: number; open: { value: number } };

const holes: ColliderHole[] = [];

/** Lets rays through `hole` while it is open. Returns a function that removes it. */
export function addColliderHole(hole: ColliderHole): () => void {
  holes.push(hole);
  return () => {
    const i = holes.indexOf(hole);
    if (i >= 0) holes.splice(i, 1);
  };
}

function inOpenHole(x: number, y: number, z: number): boolean {
  for (const h of holes) {
    if (h.open.value <= 0.5 || y < h.y0 || y > h.y1) continue;
    const dx = x - h.x;
    const dz = z - h.z;
    const c = Math.cos(h.ry);
    const s = Math.sin(h.ry);
    const lx = c * dx - s * dz;
    const lz = s * dx + c * dz;
    if (lx > h.x0 && lx < h.x1 && lz > h.z0 && lz < h.z1) return true;
  }
  return false;
}

/** Past a hit inside an open hole, the ray carries on from just beyond it, at most this many times. */
const MAX_HOLE_SKIPS = 6;
const HOLE_STEP = 0.02;

/**
 * Distance along the ray (unit direction) to the first building surface, or `maxDist` if nothing
 * is hit before it. A hit inside an open doorway (`addColliderHole`) is passed through.
 */
export function raycastBuildings(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxDist: number,
): number {
  if (holes.length === 0) return castOnce(ox, oy, oz, dx, dy, dz, maxDist);
  let from = 0;
  for (let i = 0; i <= MAX_HOLE_SKIPS; i++) {
    const t = from + castOnce(ox + dx * from, oy + dy * from, oz + dz * from, dx, dy, dz, maxDist - from);
    if (t >= maxDist) return maxDist;
    if (!inOpenHole(ox + dx * t, oy + dy * t, oz + dz * t)) return t;
    from = t + HOLE_STEP;
    if (from >= maxDist) return maxDist;
  }
  return maxDist;
}

function castOnce(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxDist: number,
): number {
  let best = maxDist;
  const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
  for (const c of colliders) {
    const enter = boxEnter(c.box, 0, ox, oy, oz, ix, iy, iz, best);
    if (enter === Infinity) continue;
    if (!c.bvh) {
      // Not built yet: the box is the answer (never farther than the real surface inside it).
      best = Math.min(best, enter);
      prioritize(c.mesh);
      continue;
    }
    best = raycastBvh(c.bvh, ox, oy, oz, dx, dy, dz, ix, iy, iz, best);
  }
  return best;
}
