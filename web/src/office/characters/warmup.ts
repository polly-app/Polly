// Warmup (Requirement 17): compile an object's shader programs and upload its textures before it
// is first shown, so the first frame that draws it does not stall.
//
// 1. Programs: `renderer.compileAsync(root, camera, scene)` per root, which uses
//    KHR_parallel_shader_compile where available and is compiled with the scene's real lights. If
//    it is missing or rejects, `renderer.compile` runs instead, one root per frame.
// 2. Textures: `renderer.initTexture` per texture, in slices of at most `sliceMs` per frame
//    (pass `Infinity` during the Loading_State, when nothing is being shown).
//
// The roots must be in `scene` or be compiled against it: `compile` builds programs for every mesh
// under a root, visible or not, with the lights of `scene`. A hidden group far below the island is
// the usual way (see preload.ts and interior/prewarm.ts).

import type { Camera, Object3D, Scene, Texture, WebGLRenderer } from "three";
import { collectTextures } from "./loaders";

export type WarmupOptions = {
  /** Longest stretch of texture uploads per frame, in ms. Default 4. */
  sliceMs?: number;
  /** Stops the warmup early (for example when the floor it was for is dropped). */
  signal?: AbortSignal;
};

const nextFrame = () =>
  new Promise<void>((resolve) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => resolve()) : setTimeout(resolve, 16)));

let compileWarned = false;

export async function warmup(gl: WebGLRenderer, scene: Scene, camera: Camera, roots: Object3D[], opts: WarmupOptions = {}): Promise<void> {
  const sliceMs = opts.sliceMs ?? 4;
  const aborted = () => opts.signal?.aborted === true;

  for (const root of roots) {
    if (aborted()) return;
    try {
      await gl.compileAsync(root, camera, scene);
    } catch (e) {
      if (import.meta.env.DEV && !compileWarned) {
        compileWarned = true;
        console.warn("[warmup] compileAsync failed; compiling synchronously, one object per frame", e);
      }
      gl.compile(root, camera, scene);
      await nextFrame();
    }
  }

  const textures = new Set<Texture>();
  for (const root of roots) collectTextures(root, textures);
  let start = performance.now();
  for (const texture of textures) {
    if (aborted()) return;
    if (performance.now() - start >= sliceMs) {
      await nextFrame();
      start = performance.now();
    }
    gl.initTexture(texture);
    // integration: registerTexture(texture) from perf/textureMemory (Texture_Memory_Estimate).
  }
}
