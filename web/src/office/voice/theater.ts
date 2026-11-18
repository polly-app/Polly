// Theater view: while a screen is shared and I am in the boardroom, the camera can lock straight
// onto the boardroom display. The Explorer asks `theaterCamera` before placing its follow camera;
// Esc (or leaving the boardroom, or the share ending) frees it.

import { type Camera, type Object3D, PerspectiveCamera, Vector3 } from "three";
import { BOARDROOM } from "./hearing";
import { media, voiceRoom } from "./voiceRoomStore";

/** The display's video plane (set by BoardroomScreen while the CEO floor is drawn). */
let anchor: Object3D | null = null;
export const setScreenAnchor = (o: Object3D | null) => {
  anchor = o;
};

const MARGIN = 1.12;
const centre = new Vector3();
const normal = new Vector3();

/** Places the camera in front of the display and returns true, or returns false when theater view is off. */
export function theaterCamera(camera: Camera): boolean {
  if (voiceRoom.get().theater !== "scene" || !anchor || !media.screen) return false;
  anchor.updateWorldMatrix(true, false);
  anchor.getWorldPosition(centre);
  anchor.getWorldDirection(normal);
  const fov = camera instanceof PerspectiveCamera ? (camera.fov * Math.PI) / 180 : (42 * Math.PI) / 180;
  const aspect = camera instanceof PerspectiveCamera ? camera.aspect : 16 / 9;
  const t = Math.tan(fov / 2);
  const d = Math.max(((BOARDROOM.display.height / 2) * MARGIN) / t, ((BOARDROOM.display.width / 2) * MARGIN) / (t * aspect));
  camera.position.copy(centre).addScaledVector(normal, d);
  camera.lookAt(centre);
  return true;
}
