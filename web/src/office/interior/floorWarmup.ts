// Warming a floor before anyone sees it: compile its shader programs and upload its textures while
// it is mounted hidden (Floor_Cache), and ask whether its colliders are built. The two functions
// are adapters: the real implementations live in other parts of the app and are wired in by the
// integration of the performance work.

import type { Camera, Material, Mesh, Object3D, Scene, Texture, WebGLRenderer } from "three";

/**
 * Compiles every program the floor under `root` needs and uploads its textures. Resolves when done.
 *
 * integration: replace the body with `warmup(gl, scene, camera, [root])` from
 * `characters/warmup.ts` (compileAsync with KHR_parallel_shader_compile, then `initTexture` sliced
 * across frames) once that module is on this branch.
 */
export async function warmupFloor(gl: WebGLRenderer, scene: Scene, camera: Camera, root: Object3D): Promise<void> {
  // `compile` walks visible objects only: show the hidden floor for the synchronous part of the
  // call (no frame is drawn in between), then hide it again.
  const was = root.visible;
  root.visible = true;
  let done: Promise<unknown>;
  try {
    done = gl.compileAsync(root, camera, scene);
  } finally {
    root.visible = was;
  }
  await done;
  const textures = new Set<Texture>();
  root.traverse((o) => {
    const m = (o as Mesh).material as Material | Material[] | undefined;
    for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
      for (const v of Object.values(mat)) if (v && (v as Texture).isTexture) textures.add(v as Texture);
    }
  });
  for (const t of textures) gl.initTexture(t);
}

/**
 * Whether the colliders of a floor are built. Interior collision is the pure layout data
 * (`layoutFor(level, seed).walkable`), which needs no build, so this is true.
 *
 * integration: when `world/colliderQueue.ts` holds colliders for interior floors, return its
 * per-floor "colliders built" answer here.
 */
export function collidersBuiltFor(level: number): boolean {
  void level;
  return true;
}
