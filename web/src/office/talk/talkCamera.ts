// The camera while the user sits with someone, or at their desk. The Explorer asks `talkCamera`
// before it places its follow camera (as it does for theater view); when the scene lets go, the
// follow camera takes over through `applyHandoff`, which eases from the last staged view into its
// own over a second, so the camera never jumps.
//
// Shots, in the HQ's frame (the floor group sits at the HQ base):
//   talk  from the user's left, a little above their eyes, close on the agent: head and body to
//         the knees. The face is held in the middle of the strip of window the landscape tablet
//         leaves free (its left edge, `talkView.leftEdge`), in the upper part, so it reads like a
//         call.
//   desk  from behind the executive chair, over the user's left shoulder, across the desk to the
//         guest chairs and the room, with the lift at the far end (who is coming in).
//
// A change of shot is a slow dolly (ease in and out); a cut (behind the dip to black) snaps.

import { type Camera, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { floorY } from "../interior/dimensions";
import { frameLot, localToWorld } from "../interior/hqFrame";
import { interiorSession } from "../interior/interiorStore";
import { CEO_CHAIR, type UserSeat } from "./talkPlaces";
import { talkStore } from "./talkStore";
import type { Spot } from "../interior/types";

/** The tablet's left edge as a share of the window's width, while the talk layout is up. */
export const talkView = { leftEdge: 0.5 };

/**
 * What the director has staged: `desk` once the user is in the executive chair (set behind the
 * dip to black, cleared once they are back on their feet), so the camera never moves early.
 */
export const stage = { desk: false };

/** Seated eye height above the seat (a Rocketbox character in the sit clip). */
export const HEAD_ABOVE_SEAT = 0.84;

/**
 * Where the talk camera sits from the user's eyes: behind, to the left, and up (metres); then it
 * moves in along its line of sight until it is no further than `reach` from the agent's face (the
 * close-up), and `lift` is how far above the middle of the window the face is held (share of the
 * half height).
 */
export type ShoulderRig = { back: number; side: number; rise: number; reach: number; lift: number };
/** Armchairs face to face: on the agent in the chair, the whole seated figure in the narrow strip. */
const NOOK_RIG: ShoulderRig = { back: 1.0, side: 0.62, rise: 0.12, reach: 2.25, lift: 0.22 };
/** Across the desk: higher, so the line of sight clears the user's monitor. */
const DESK_RIG: ShoulderRig = { back: 0.45, side: 0.58, rise: 0.36, reach: 2.4, lift: 0.22 };

/** Seconds a change of shot takes, and the hand back to the follow camera. */
const DOLLY = 1.25;
const HANDOFF = 1.15;

const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

type Shot = { key: string; pos: Vector3; look: Vector3 };

const shot: Shot = { key: "", pos: new Vector3(), look: new Vector3() };
const cam = {
  active: false,
  key: "",
  t: 1,
  snap: false,
  fromPos: new Vector3(),
  fromLook: new Vector3(),
  look: new Vector3(),
};
/** Where the follow camera eases from once the scene lets go. */
export const handoff = { t: 1, pos: new Vector3(), quat: new Quaternion() };

/** The next frame snaps to its shot (the cut behind the dip to black). */
export const talkCut = () => {
  cam.snap = true;
};

const tmp = { a: new Vector3(), b: new Vector3(), f: new Vector3(), q: new Quaternion(), p: new Vector3() };

/** A point in the HQ's frame (`y` above the floor of `level`) in world space. */
function world(level: number, x: number, y: number, z: number, out: Vector3): Vector3 {
  const [wx, wz] = localToWorld(x, z);
  return out.set(wx, floorY(level, frameLot().baseY) + y, wz);
}

/** Horizontal field of view (radians) of a camera. */
function hfov(camera: Camera): number {
  const p = camera as PerspectiveCamera;
  const v = MathUtils.degToRad(p.isPerspectiveCamera ? p.fov : 42);
  return 2 * Math.atan(Math.tan(v / 2) * (p.isPerspectiveCamera ? p.aspect : 16 / 9));
}

/**
 * The talk shot: the camera over the user's left shoulder; the agent's face at `ndcX` across the
 * window (−1 left edge, 1 right) and a little above the middle. Exported for the tests.
 */
export function talkShot(
  user: { x: number; z: number; head: number },
  face: { x: number; y: number; z: number },
  ndcX: number,
  hfovRad: number,
  vfovRad: number,
  out: Shot,
  rig: ShoulderRig = NOOK_RIG,
): Shot {
  // Facing the agent, flat.
  let fx = face.x - user.x;
  let fz = face.z - user.z;
  const d = Math.hypot(fx, fz) || 1;
  fx /= d;
  fz /= d;
  // Left of someone facing (fx, fz) is (fz, -fx) in this frame.
  const lx = fz;
  const lz = -fx;
  out.pos.set(user.x - fx * rig.back + lx * rig.side, user.head + rig.rise, user.z - fz * rig.back + lz * rig.side);
  // In toward the face for the close-up, never nearer than `reach`.
  const dir = tmp.f.set(face.x - out.pos.x, face.y - out.pos.y, face.z - out.pos.z);
  const far = dir.length();
  dir.normalize();
  if (far > rig.reach) out.pos.addScaledVector(dir, far - rig.reach);
  const range = Math.min(far, rig.reach);
  // Straight at the face, then turned right so the face sits at ndcX, then down so it sits above
  // the middle.
  const turn = Math.atan(Math.abs(ndcX) * Math.tan(hfovRad / 2)) * Math.sign(-ndcX);
  // Turning right (negative yaw about +y) moves the face left on screen.
  const c = Math.cos(-turn);
  const s = Math.sin(-turn);
  const x = dir.x * c + dir.z * s;
  const z = -dir.x * s + dir.z * c;
  dir.set(x, dir.y, z);
  out.look.copy(out.pos).addScaledVector(dir, range);
  out.look.y -= range * Math.tan(vfovRad / 2) * rig.lift;
  return out;
}

/** The face of someone sitting on `spot`, in world space. */
function faceOf(level: number, spot: Pick<Spot, "x" | "z" | "seatY">, out: Vector3): Vector3 {
  return world(level, spot.x, (spot.seatY ?? 0.45) + HEAD_ABOVE_SEAT, spot.z, out);
}

function userHead(level: number, seat: UserSeat, out: Vector3): Vector3 {
  return world(level, seat.x, seat.seatY + HEAD_ABOVE_SEAT, seat.z, out);
}

/** The shot the scene wants now, or null when the follow camera should have it. */
function wanted(camera: Camera): Shot | null {
  const s = talkStore.get();
  if (!interiorSession.active) return null;
  const level = s.phase !== "off" ? s.level : interiorSession.level;
  const user = s.user ?? (stage.desk ? CEO_CHAIR : null);
  // Getting up from a nook or the sitting group: a slow pull back to see both stand, from behind
  // the user's side, before the follow camera takes over.
  if (s.phase === "out" && s.agent && s.user) {
    const u = s.user;
    const a = s.agent;
    let fx = a.x - u.x;
    let fz = a.z - u.z;
    const d = Math.hypot(fx, fz) || 1;
    fx /= d;
    fz /= d;
    world(level, u.stand[0] - fx * 2.4 + fz * 1.1, 2.05, u.stand[1] - fz * 2.4 - fx * 1.1, shot.pos);
    world(level, (u.x + a.x) / 2 + fx * 0.3, 1.0, (u.z + a.z) / 2 + fz * 0.3, shot.look);
    shot.key = `rise:${s.agentId}:${level}`;
    return shot;
  }
  // Talking, seated: the talk shot.
  const talking = s.phase === "on" && s.arrived;
  if (talking && s.agent && user) {
    const u = userHead(level, user, tmp.a);
    const f = faceOf(level, s.agent, tmp.b);
    const p = camera as PerspectiveCamera;
    const v = MathUtils.degToRad(p.isPerspectiveCamera ? p.fov : 42);
    talkShot({ x: u.x, z: u.z, head: u.y }, f, talkView.leftEdge - 1, hfov(camera), v, shot, user === CEO_CHAIR ? DESK_RIG : NOOK_RIG);
    shot.key = `talk:${s.agentId}:${level}`;
    return shot;
  }
  if (stage.desk) {
    // Over the left shoulder of the user in the executive chair, across the desk to the room.
    world(level, -0.62, 1.58, 8.55, shot.pos);
    world(level, 0.35, 0.98, 2.6, shot.look);
    shot.key = `desk:${level}`;
    return shot;
  }
  return null;
}

/**
 * Places the camera for the scene and returns true, or returns false (the follow camera's turn).
 * When it lets go, it leaves `handoff` for the follow camera to ease out of.
 */
export function talkCamera(camera: Camera, rawDt: number): boolean {
  const w = wanted(camera);
  if (!w) {
    if (cam.active) {
      cam.active = false;
      cam.key = "";
      handoff.t = 0;
      handoff.pos.copy(camera.position);
      handoff.quat.copy(camera.quaternion);
    }
    return false;
  }
  const dt = Math.min(rawDt, 0.1);
  if (!cam.active || cam.snap) {
    // Taking over: from wherever the camera is (a snap starts right on the shot).
    cam.fromPos.copy(cam.snap ? w.pos : camera.position);
    cam.fromLook.copy(cam.snap ? w.look : tmp.p.copy(camera.position).add(camera.getWorldDirection(tmp.f).multiplyScalar(w.pos.distanceTo(w.look))));
    cam.t = cam.snap ? 1 : 0;
    cam.key = w.key;
    cam.active = true;
    cam.snap = false;
    handoff.t = 1;
  } else if (w.key !== cam.key) {
    cam.fromPos.copy(camera.position);
    cam.fromLook.copy(cam.look);
    cam.t = 0;
    cam.key = w.key;
  }
  cam.t = Math.min(cam.t + dt / DOLLY, 1);
  const k = easeInOut(cam.t);
  camera.position.copy(cam.fromPos).lerp(w.pos, k);
  cam.look.copy(cam.fromLook).lerp(w.look, k);
  camera.lookAt(cam.look);
  return true;
}

/** Eases the follow camera's pose (already placed this frame) out of the scene's last view. */
export function applyHandoff(camera: Camera, rawDt: number): void {
  if (handoff.t >= 1) return;
  handoff.t = Math.min(handoff.t + Math.min(rawDt, 0.1) / HANDOFF, 1);
  const k = easeInOut(handoff.t);
  tmp.p.copy(camera.position);
  camera.position.copy(handoff.pos).lerp(tmp.p, k);
  tmp.q.copy(camera.quaternion);
  camera.quaternion.copy(handoff.quat).slerp(tmp.q, k);
}

/** True while the scene holds the camera (the world camera's tablet tilt stays off). */
export const talkHoldsCamera = (): boolean => cam.active;
