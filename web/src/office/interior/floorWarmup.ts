// Warming a floor before anyone sees it: compile its shader programs and upload its textures while
// it is mounted hidden (Floor_Cache), and ask whether its colliders are built.

import type { Camera, Object3D, Scene, WebGLRenderer } from "three";
import { warmup } from "../characters/warmup";

/**
 * Compiles every program the floor under `root` needs and uploads its textures (sliced across
 * frames, counted by the perf overlay). Resolves when done.
 */
export async function warmupFloor(gl: WebGLRenderer, scene: Scene, camera: Camera, root: Object3D, signal?: AbortSignal): Promise<void> {
  // `compile` walks visible objects only: show the hidden floor for the synchronous start of the
  // call (it compiles before its first await, and no frame is drawn in between), then hide it again.
  const was = root.visible;
  root.visible = true;
  let done: Promise<void>;
  try {
    done = warmup(gl, scene, camera, [root], { signal });
  } finally {
    root.visible = was;
  }
  await done;
}

/**
 * Whether the colliders of a floor are built. Interior collision is the pure layout data
 * (`layoutFor(level, seed).walkable`), which needs no build, so this is true.
 *
 * Interior floors register no BVH colliders (`world/colliderQueue.ts` is for the outdoor meshes),
 * so there is nothing to wait for.
 */
export function collidersBuiltFor(level: number): boolean {
  void level;
  return true;
}
