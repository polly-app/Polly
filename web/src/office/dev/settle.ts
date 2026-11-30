// settle: waits until nothing is loading (drei's loading store, which follows three's default
// loading manager), then for a few drawn frames so new textures are uploaded and shown, then
// (briefly) for the camera to stop moving, so a picture after a teleport is not mid-ease.

import { useProgress } from "@react-three/drei";
import { frames, officeRoot } from "./canvas";

export type SettleOptions = { frames?: number; timeoutMs?: number; stillMs?: number };
export type Settled = { waitedMs: number; frames: number; cameraStill: boolean };

const idle = (): boolean => {
  const p = useProgress.getState();
  return !p.active && p.loaded >= p.total;
};

/** The office camera's pose as numbers, or null when there is no canvas. */
const cameraPose = (): number[] | null => {
  const cam = officeRoot()?.getState().camera;
  return cam ? [...cam.position.toArray(), ...cam.quaternion.toArray()] : null;
};

/**
 * Waits up to `stillMs` for the camera to hold still for 5 frames (the arrival ease after a
 * teleport, the fly-in). A camera that keeps moving (a walking player) is not an error: false.
 */
async function cameraStill(stillMs: number): Promise<boolean> {
  const start = performance.now();
  let last = cameraPose();
  let still = 0;
  while (performance.now() - start < stillMs) {
    await frames(1);
    const now = cameraPose();
    const moved = !last || !now || now.some((v, i) => Math.abs(v - last![i]) > 1e-3);
    still = moved ? 0 : still + 1;
    if (still >= 5) return true;
    last = now;
  }
  return false;
}

export async function settle(opts: SettleOptions = {}): Promise<Settled> {
  const n = opts.frames ?? 3;
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const start = performance.now();
  // Idle must hold across the frames: a new load starting meanwhile goes round again.
  for (;;) {
    while (!idle()) {
      if (performance.now() - start > timeoutMs) {
        const p = useProgress.getState();
        throw new Error(`Still loading after ${timeoutMs} ms: ${p.loaded} of ${p.total} files${p.item ? ` (last: ${p.item})` : ""}.`);
      }
      await frames(1);
    }
    await frames(n);
    if (idle()) {
      const still = await cameraStill(opts.stillMs ?? 3000);
      return { waitedMs: Math.round(performance.now() - start), frames: n, cameraStill: still };
    }
  }
}
