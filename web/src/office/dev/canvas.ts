// The office's react-three-fiber root, found from outside the canvas (the hook adds no component
// to the scene): its renderer, scene and camera, and a frame callback that runs after the
// Explorer's camera and before the frame is drawn.

import { _roots, type RootState } from "@react-three/fiber";
import type { RefObject } from "react";

/** The office canvas's store: the root whose canvas is on the page and is not the tablet's. */
export function officeRoot(): { getState(): RootState } | null {
  for (const [canvas, root] of _roots) {
    if (!(canvas instanceof HTMLCanvasElement) || !canvas.isConnected) continue;
    if (canvas.closest(".hub-device-canvas")) continue;
    return root.store;
  }
  return null;
}

/**
 * Calls `fn` every frame of the office canvas. Priority 0 (so the canvas keeps drawing by
 * itself), added after the scene mounted: it runs after the Explorer's frame. Returns the off.
 */
export function onOfficeFrame(fn: (state: RootState, dt: number) => void): () => void {
  const store = officeRoot();
  if (!store) throw new Error("The office canvas is not on the page yet.");
  const ref: RefObject<(state: RootState, dt: number) => void> = { current: fn };
  return store.getState().internal.subscribe(ref, 0, store as Parameters<RootState["internal"]["subscribe"]>[2]);
}

/** Resolves after `n` drawn frames (requestAnimationFrame). */
export function frames(n: number): Promise<void> {
  return new Promise((resolve) => {
    let left = Math.max(0, Math.floor(n));
    const step = () => (left-- <= 0 ? resolve() : requestAnimationFrame(step));
    step();
  });
}
