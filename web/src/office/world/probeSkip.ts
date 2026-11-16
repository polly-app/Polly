// What the towers' reflection probes (Buildings.tsx) do not draw: the HQ interior and the
// characters. Neither can be made out in a tower's reflection, and drawing them into a cube target
// is expensive at the wrong moment. A render target has no tone mapping, so every material drawn
// there needs a second program, and the last probe sweep (frame 420, a few seconds after load,
// while the player is walking up to the HQ from the spawn point by its doors) compiled the
// characters' and the lobby's programs again: a frame of 1 to 3 s.
//
// Runs as a render hook (renderHooks.ts): before a render into a cube target it hides the given
// roots and every skinned mesh in the scene, after it shows them again.

import type { Object3D, Scene, WebGLCubeRenderTarget } from "three";
import { addRenderHook } from "./renderHooks";

/** Installs the skip. `roots` are read on every probe render (refs may fill in later). */
export function installProbeSkip(scene: Scene, roots: () => (Object3D | null)[]): () => void {
  const hidden: Object3D[] = [];
  return addRenderHook(
    scene,
    -100,
    (_gl, s, _camera, target) => {
      if (!(target as WebGLCubeRenderTarget | null)?.isWebGLCubeRenderTarget) return;
      for (const r of roots()) {
        if (r?.visible) {
          r.visible = false;
          hidden.push(r);
        }
      }
      s.traverseVisible((o) => {
        if ((o as { isSkinnedMesh?: boolean }).isSkinnedMesh) {
          o.visible = false;
          hidden.push(o);
        }
      });
    },
    () => {
      for (const o of hidden) o.visible = true;
      hidden.length = 0;
    },
  );
}
