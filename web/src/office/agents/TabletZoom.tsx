// The camera move into a desk tablet and back. While a zoomed chat is opening, open or closing,
// this component renders the frame itself: after everything else has run it blends the camera
// from where its owner (the explorer or the orbit controls) put it toward a point in front of
// the tablet, renders, and puts the camera back. The owners never notice, so nothing else in
// the scene has to know about the zoom, and closing lands exactly where the camera was.
//
// With reduced motion the focus store never asks for a zoom, and this renders nothing.

import { useFrame, useThree } from "@react-three/fiber";
import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { tabletAnchors } from "./tabletAnchors";
import { tabletFocus, useTabletFocus, ZOOM_MS } from "./tabletFocus";

/** The centre of the screen and its outward normal, in the tablet model's own frame. */
const LEAN = MathUtils.degToRad(20);
const SCREEN_CENTRE = new Vector3(0, 0.012 + Math.cos(LEAN) * 0.116, Math.sin(LEAN) * -0.116 + 0.0);
const SCREEN_NORMAL = new Vector3(0, Math.sin(LEAN), Math.cos(LEAN));
/** How far in front of the screen the camera ends up (the camera's near plane is 0.3). */
const VIEW_DISTANCE = 0.44;

const UP = new Vector3(0, 1, 0);
const centre = new Vector3();
const normal = new Vector3();
const eye = new Vector3();
const basePos = new Vector3();
const baseQuat = new Quaternion();
const targetQuat = new Quaternion();
const look = new Matrix4();
const anchorQuat = new Quaternion();

const ease = (t: number) => t * t * (3 - 2 * t);

function ZoomRender() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  // Priority 1: runs after every other frame callback and takes over the render call.
  useFrame(() => {
    const focus = tabletFocus.get();
    const anchor = focus.agentId ? tabletAnchors.get(focus.agentId) : undefined;
    const t = MathUtils.clamp((performance.now() - focus.since) / ZOOM_MS, 0, 1);
    const k = focus.phase === "in" ? ease(t) : focus.phase === "out" ? 1 - ease(t) : focus.phase === "open" ? 1 : 0;
    if (!anchor || k <= 0) {
      gl.render(scene, camera);
      return;
    }
    anchor.updateWorldMatrix(true, false);
    centre.copy(SCREEN_CENTRE).applyMatrix4(anchor.matrixWorld);
    anchor.getWorldQuaternion(anchorQuat);
    normal.copy(SCREEN_NORMAL).applyQuaternion(anchorQuat);
    eye.copy(centre).addScaledVector(normal, VIEW_DISTANCE);
    targetQuat.setFromRotationMatrix(look.lookAt(eye, centre, UP));

    basePos.copy(camera.position);
    baseQuat.copy(camera.quaternion);
    camera.position.lerp(eye, k);
    camera.quaternion.slerp(targetQuat, k);
    camera.updateMatrixWorld();
    gl.render(scene, camera);
    camera.position.copy(basePos);
    camera.quaternion.copy(baseQuat);
    camera.updateMatrixWorld();
  }, 1);
  return null;
}

/** Mount inside the Canvas. */
export function TabletZoom() {
  const focus = useTabletFocus();
  return focus.zoom && focus.phase !== "closed" ? <ZoomRender /> : null;
}
