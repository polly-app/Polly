// The camera while seated at the round table. The Explorer asks `seatCamera` before it places its
// follow camera (as it does for theater view and the talk scene):
//   0      the table: from just behind my head, across the table to the people and screens opposite
//   1 to 4 theater view of that screen: straight in front of it, the picture filling the view
//   full   while a screen's full view is open (spec meeting-screens): the table view tilted up so
//          the camera discs across sit in the band under the overlay
// A change of view is a short dolly (ease in and out). Getting up hands the camera back through the
// talk scene's `handoff`, so the follow camera eases out of the last view instead of jumping.

import { type Camera, MathUtils, type PerspectiveCamera, Vector3 } from "three";
import { floorY } from "../interior/dimensions";
import { frameLot, localToWorld } from "../interior/hqFrame";
import { MEETING_LEVEL } from "../interior/specialFloors";
import { handoff } from "../talk/talkCamera";
import { meetingStore } from "./meetingStore";
import { screenUi } from "./screenUi";
import { facesShot, screenByNumber, screenShot, type Shot, tableShot } from "./seatPlaces";

const DOLLY = 0.9;
const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

const cam = { active: false, key: "", t: 1, fromPos: new Vector3(), fromLook: new Vector3(), look: new Vector3() };
const want = { pos: new Vector3(), look: new Vector3() };
const tmp = new Vector3();

function toWorld(p: readonly [number, number, number], out: Vector3): Vector3 {
  const [x, z] = localToWorld(p[0], p[2]);
  return out.set(x, floorY(MEETING_LEVEL, frameLot().baseY) + p[1], z);
}

/** The view the seat wants now, or null when the follow camera should have it. */
function wanted(camera: Camera): string | null {
  const s = meetingStore.get();
  if (s.phase !== "seated" || s.seat === null) return null;
  let shot: Shot;
  const full = screenUi.get().full !== null;
  const p0 = camera as PerspectiveCamera;
  if (full) shot = facesShot(s.seat, MathUtils.degToRad(p0.isPerspectiveCamera ? p0.fov : 42));
  else if (s.look === 0) shot = tableShot(s.seat);
  else {
    const p = camera as PerspectiveCamera;
    const vfov = MathUtils.degToRad(p.isPerspectiveCamera ? p.fov : 42);
    shot = screenShot(screenByNumber(s.look), vfov, p.isPerspectiveCamera ? p.aspect : 16 / 9);
  }
  toWorld(shot.pos, want.pos);
  toWorld(shot.look, want.look);
  return `${s.seat}:${full ? "full" : s.look}`;
}

/** Places the camera for the seat and returns true, or returns false (the follow camera's turn). */
export function seatCamera(camera: Camera, rawDt: number): boolean {
  const key = wanted(camera);
  if (!key) {
    if (cam.active) {
      cam.active = false;
      cam.key = "";
      handoff.t = 0;
      handoff.pos.copy(camera.position);
      handoff.quat.copy(camera.quaternion);
    }
    return false;
  }
  if (!cam.active || key !== cam.key) {
    // From wherever the camera is now: the follow camera on sitting down, the last view on a change.
    cam.fromPos.copy(camera.position);
    cam.fromLook.copy(cam.active ? cam.look : tmp.copy(camera.position).add(camera.getWorldDirection(tmp.clone()).multiplyScalar(want.pos.distanceTo(want.look))));
    cam.t = 0;
    cam.key = key;
    cam.active = true;
    handoff.t = 1;
  }
  cam.t = Math.min(cam.t + Math.min(rawDt, 0.1) / DOLLY, 1);
  const k = easeInOut(cam.t);
  camera.position.copy(cam.fromPos).lerp(want.pos, k);
  cam.look.copy(cam.fromLook).lerp(want.look, k);
  camera.lookAt(cam.look);
  return true;
}

/** True while the seat holds the camera. */
export const seatHoldsCamera = (): boolean => cam.active;
