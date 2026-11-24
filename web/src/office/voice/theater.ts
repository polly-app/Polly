// Theater view: the camera straight in front of a screen, far enough back that the whole picture
// fits with a small margin. `theaterShot` takes any screen's pose: the boardroom display here, and
// the Meeting floor's four screens from a seat (meeting/SeatCamera.ts passes `MEETING_SCREENS[n]`).
//
// The boardroom: while a screen is shared and I am in the boardroom, the camera can lock straight
// onto its display. The Explorer asks `theaterCamera` before placing its follow camera; Esc (or
// leaving the boardroom, or the share ending) frees it.

import { type Camera, type Object3D, PerspectiveCamera, Vector3 } from "three";
import { BOARDROOM } from "./hearing";
import { theaterDistance } from "./theaterShot";
import { media, voiceRoom } from "./voiceRoomStore";

export { type ScreenPose, theaterDistance, theaterShot } from "./theaterShot";

/** The display's video plane (set by BoardroomScreen while the CEO floor is drawn). */
let anchor: Object3D | null = null;
export const setScreenAnchor = (o: Object3D | null) => {
  anchor = o;
};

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
  const d = theaterDistance(BOARDROOM.display, fov, aspect);
  camera.position.copy(centre).addScaledVector(normal, d);
  camera.lookAt(centre);
  return true;
}
