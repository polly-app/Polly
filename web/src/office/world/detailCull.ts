// Hides far city detail while the player is inside the HQ.
//
// Meshes register themselves: whole objects (a road, a lot's street furniture) are shown or hidden
// by `visible`; instanced meshes (trees, bushes) keep a master copy of their instance buffers and
// have the kept instances written to the front with `count` cut down. `restore` puts every
// buffer, count and flag back exactly. Terrain, water, sky, the HQ and every glass shell are never
// registered, so the skyline and the ground stay.

import { type InstancedMesh, type Object3D } from "three";
import { type RefObject, useLayoutEffect } from "react";
import { DETAIL_CULL_DISTANCE, DETAIL_CULL_STEP } from "../interior/dimensions";
import { selectVisible } from "./detailCullCore";

type ObjectEntry = { object: Object3D; x: number; z: number; radius: number; wasVisible: boolean };
type InstanceEntry = {
  mesh: InstancedMesh;
  centers: Float32Array;
  n: number;
  radius: number;
  /** Copies of the buffers as they were before the first cull (null while not culled). */
  matrices: Float32Array | null;
  colors: Float32Array | null;
};

export function createDetailCull(distance = DETAIL_CULL_DISTANCE, step = DETAIL_CULL_STEP) {
  const objects = new Set<ObjectEntry>();
  const instances = new Set<InstanceEntry>();
  let applied = false;
  let at: [number, number] = [0, 0];

  function cullObject(e: ObjectEntry) {
    const d = Math.hypot(e.x - at[0], e.z - at[1]);
    e.object.visible = Math.max(0, d - e.radius) <= distance ? e.wasVisible : false;
  }

  function cullInstances(e: InstanceEntry) {
    const { mesh } = e;
    // The master copy is taken once, before the first cull, and every pass reads from it.
    e.matrices ??= mesh.instanceMatrix.array.slice() as Float32Array;
    if (mesh.instanceColor) e.colors ??= mesh.instanceColor.array.slice() as Float32Array;
    const kept = selectVisible(e.centers, e.n, at[0], at[1], distance, e.radius);
    const m = mesh.instanceMatrix.array as Float32Array;
    for (let k = 0; k < kept.length; k++) m.set(e.matrices.subarray(kept[k] * 16, kept[k] * 16 + 16), k * 16);
    if (mesh.instanceColor && e.colors) {
      const c = mesh.instanceColor.array as Float32Array;
      for (let k = 0; k < kept.length; k++) c.set(e.colors.subarray(kept[k] * 3, kept[k] * 3 + 3), k * 3);
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.count = kept.length;
    mesh.instanceMatrix.needsUpdate = true;
  }

  function restoreInstances(e: InstanceEntry) {
    if (!e.matrices) return;
    (e.mesh.instanceMatrix.array as Float32Array).set(e.matrices);
    e.mesh.instanceMatrix.needsUpdate = true;
    if (e.mesh.instanceColor && e.colors) {
      (e.mesh.instanceColor.array as Float32Array).set(e.colors);
      e.mesh.instanceColor.needsUpdate = true;
    }
    e.mesh.count = e.n;
    e.matrices = null;
    e.colors = null;
  }

  function restoreObject(e: ObjectEntry) {
    e.object.visible = e.wasVisible;
  }

  const api = {
    /** True between `apply` and `restore`. */
    isApplied: () => applied,

    /** Where the last pass was centred and the cull distance (CullSystem applies the same gate). */
    anchor: () => ({ x: at[0], z: at[1], dist: distance }),

    /** Registers a whole object. Returns a function that unregisters it (and shows it again). */
    registerObject(object: Object3D, x: number, z: number, radius: number): () => void {
      const e: ObjectEntry = { object, x, z, radius, wasVisible: object.visible };
      objects.add(e);
      if (applied) cullObject(e);
      return () => {
        restoreObject(e);
        objects.delete(e);
      };
    },

    /** Registers an instanced mesh. `xz` holds one (x, z) pair per instance, in instance order. */
    registerInstances(mesh: InstancedMesh, xz: Float32Array, radius: number): () => void {
      const e: InstanceEntry = { mesh, centers: xz, n: Math.floor(xz.length / 2), radius, matrices: null, colors: null };
      instances.add(e);
      if (applied) cullInstances(e);
      return () => {
        restoreInstances(e);
        instances.delete(e);
      };
    },

    /** Culls everything farther than the cull distance from the player at (px, pz). */
    apply(px: number, pz: number) {
      applied = true;
      at = [px, pz];
      objects.forEach(cullObject);
      instances.forEach(cullInstances);
    },

    /** Per-frame call: recomputes only when the player has moved more than the step since the last pass. */
    update(px: number, pz: number) {
      if (!applied) return;
      if (Math.hypot(px - at[0], pz - at[1]) <= step) return;
      api.apply(px, pz);
    },

    /** Shows everything again and puts the instance buffers back exactly. */
    restore() {
      applied = false;
      objects.forEach(restoreObject);
      instances.forEach(restoreInstances);
    },
  };
  return api;
}

export const detailCull = createDetailCull();

/** Registers an instanced mesh (once its matrices are set) as culled city detail. */
export function useDetailCull(ref: RefObject<InstancedMesh | null>, items: readonly { x: number; z: number }[], radius: number) {
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || items.length === 0) return;
    const xz = new Float32Array(items.length * 2);
    items.forEach((it, i) => {
      xz[i * 2] = it.x;
      xz[i * 2 + 1] = it.z;
    });
    return detailCull.registerInstances(mesh, xz, radius);
  }, [ref, items, radius]);
}
