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
 * Distance along the ray (unit direction) to the first building surface, or `maxDist` if nothing
 * is hit before it.
 */
export function raycastBuildings(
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
