// The world camera's part in the tablet: while the iPad is up, the eyes look down at it. The
// world tips up a few degrees, the lens closes a touch, and a slow breathing sway keeps it alive
// behind the dimmed glass. Applied as a render hook (world/renderHooks.ts) to the camera's
// render matrices only, right before culling and the shadow fit, and undone after the render:
// the follow camera, the orbit controls and the lift ride keep owning the camera's position and
// rotation and never see the offset. It follows the iPad's own raise (device/motion.ts).

import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { type Camera, Matrix4, type PerspectiveCamera } from "three";
import { addRenderHook } from "../world/renderHooks";
import { progressAt, syncClock } from "./device/motion";
import { hubUi } from "./hubUi";

/** Runs before the shadow fit (0) and culling (10), so both use the looked-down view. */
const HUB_LOOK_HOOK_ORDER = -20;
/** How far the gaze drops (radians) and how much the lens closes (1 is none). */
const PITCH = 0.085;
const ZOOM = 0.94;

const saved = { world: new Matrix4(), inverse: new Matrix4(), projection: new Matrix4() };
const look = new Matrix4();
const turn = new Matrix4();

export function HubCamera() {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    let applied: Camera | null = null;
    return addRenderHook(
      scene,
      HUB_LOOK_HOOK_ORDER,
      (_gl, _scene, camera, target) => {
        if (target !== null || !(camera as PerspectiveCamera).isPerspectiveCamera) return;
        const now = performance.now();
        const c = syncClock(hubUi.get().open, now);
        const k = Math.max(0, Math.min(progressAt(c, now), 1.04));
        if (k <= 0 || c.reduced) return;
        saved.world.copy(camera.matrixWorld);
        saved.inverse.copy(camera.matrixWorldInverse);
        saved.projection.copy(camera.projectionMatrix);
        // Look down (about the camera's own x axis) plus a slow, small breathing sway.
        const t = now / 1000;
        const pitch = -PITCH * k + 0.0035 * k * Math.sin(t * 1.45);
        const yaw = 0.0025 * k * Math.sin(t * 0.83 + 0.7);
        look.makeRotationX(pitch);
        turn.makeRotationY(yaw);
        camera.matrixWorld.multiply(turn).multiply(look);
        camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
        const z = 1 / (1 + (ZOOM - 1) * Math.min(k, 1));
        camera.projectionMatrix.elements[0] *= z;
        camera.projectionMatrix.elements[5] *= z;
        applied = camera;
      },
      (_gl, _scene, camera) => {
        if (applied !== camera) return;
        camera.matrixWorld.copy(saved.world);
        camera.matrixWorldInverse.copy(saved.inverse);
        camera.projectionMatrix.copy(saved.projection);
        applied = null;
      },
    );
  }, [scene]);
  return null;
}
