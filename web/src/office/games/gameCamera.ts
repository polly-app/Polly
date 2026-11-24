// The games' camera (spec game-room-play, part B): above and behind my side of a chess board, behind
// the oche, behind the bowler and down the lane. A game sets a shot; the Explorer asks `gameCamera`
// before it places its follow camera (after the talk scene and the meeting seat), and when the
// game lets go the follow camera eases out of the last view through the talk scene's `handoff`.
//
// Shots are in the HQ's frame on the Game Room floor: x and z HQ-local, y above the floor. A new
// `key` is a short dolly from wherever the camera is; the same key with a moving shot (the bowling
// follow) tracks it smoothly.

import { type Camera, MathUtils, type PerspectiveCamera, Vector3 } from "three";
import { floorY } from "../interior/dimensions";
import { frameLot, localToWorld } from "../interior/hqFrame";
import { handoff } from "../talk/talkCamera";
import { GAME_FLOOR, onGameFloorNow } from "./stations";

export type GameShot = {
  /** A name for this view: changing it dollies, keeping it tracks. */
  key: string;
  pos: readonly [number, number, number];
  look: readonly [number, number, number];
  /** Vertical field of view (degrees) while held; the camera's own when left out. */
  fov?: number;
  /** Seconds for the dolly to this view (default 0.9). */
  dolly?: number;
  /** My own body is not drawn on this page while the view holds (a seated view from my eyes). */
  hideMe?: boolean;
};

const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

let shot: GameShot | null = null;
const cam = { active: false, key: "", t: 1, dolly: 0.9, fromPos: new Vector3(), fromLook: new Vector3(), look: new Vector3(), fromFov: 42, baseFov: 42 };
const want = { pos: new Vector3(), look: new Vector3() };
const tmp = new Vector3();

/** Sets (or with null drops) the game's view. Cheap to call every frame with the same key. */
export function setGameCamera(s: GameShot | null): void {
  shot = s;
}

export const gameShot = (): GameShot | null => shot;

/** A point on the Game Room floor in world space. */
export function gameToWorld(p: readonly [number, number, number], out: Vector3 = new Vector3()): Vector3 {
  const [x, z] = localToWorld(p[0], p[2]);
  return out.set(x, floorY(GAME_FLOOR, frameLot().baseY) + p[1], z);
}

function release(camera: Camera): void {
  cam.active = false;
  cam.key = "";
  const p = camera as PerspectiveCamera;
  if (p.isPerspectiveCamera && p.fov !== cam.baseFov) {
    p.fov = cam.baseFov;
    p.updateProjectionMatrix();
  }
  handoff.t = 0;
  handoff.pos.copy(camera.position);
  handoff.quat.copy(camera.quaternion);
}

/** Places the camera for the game and returns true, or returns false (the follow camera's turn). */
export function gameCamera(camera: Camera, rawDt: number): boolean {
  const s = shot && onGameFloorNow() ? shot : null;
  if (!s) {
    if (cam.active) release(camera);
    return false;
  }
  const p = camera as PerspectiveCamera;
  gameToWorld(s.pos, want.pos);
  gameToWorld(s.look, want.look);
  if (!cam.active || s.key !== cam.key) {
    if (!cam.active && p.isPerspectiveCamera) cam.baseFov = p.fov;
    cam.fromPos.copy(camera.position);
    cam.fromLook.copy(cam.active ? cam.look : tmp.copy(camera.position).add(camera.getWorldDirection(tmp.clone()).multiplyScalar(Math.max(1, want.pos.distanceTo(want.look)))));
    cam.fromFov = p.isPerspectiveCamera ? p.fov : 42;
    cam.t = 0;
    cam.dolly = s.dolly ?? 0.9;
    cam.key = s.key;
    cam.active = true;
    handoff.t = 1;
  }
  const dt = Math.min(rawDt, 0.1);
  if (cam.t < 1) {
    cam.t = Math.min(cam.t + dt / Math.max(0.05, cam.dolly), 1);
    const k = easeInOut(cam.t);
    camera.position.copy(cam.fromPos).lerp(want.pos, k);
    cam.look.copy(cam.fromLook).lerp(want.look, k);
    const fov = s.fov ?? cam.baseFov;
    if (p.isPerspectiveCamera && (p.fov !== fov || cam.fromFov !== fov)) {
      p.fov = MathUtils.lerp(cam.fromFov, fov, k);
      p.updateProjectionMatrix();
    }
  } else {
    // Settled: follow a moving shot closely but smoothly.
    const a = 1 - Math.exp(-dt * 10);
    camera.position.lerp(want.pos, a);
    cam.look.lerp(want.look, a);
  }
  camera.lookAt(cam.look);
  return true;
}

/** True while a game holds the camera. */
export const gameHoldsCamera = (): boolean => cam.active;

/** True while the game's view hides my own body (only on this page; others still see me). */
export const gameHidesPlayer = (): boolean => cam.active && cam.t >= 0.5 && !!shot?.hideMe;
