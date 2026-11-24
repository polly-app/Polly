// Sitting the player down at a game (spec game-room-play, part B): the chess armchairs (and any
// other `SeatPose` on the Game Room floor). The body walks (no input) to the chair's side, steps in
// front of it, is lowered into it the way agents and the meeting seat do it (`seatBlend`), held
// there (`playerControl.puppet`), and on standing up is raised and stepped back out to the side.
//
// The director (GameDirector.tsx) steps this every frame on level 26. Leaving the floor, a teleport
// or the lift drops it at once.

import { armMouseLook, releaseMouse } from "../explore/input";
import { playerControl, playerPose } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { hubUi } from "../hub/hubUi";
import { type Pose, SEAT_TIME, seatBlend } from "../interior/agentBehavior";
import { floorY } from "../interior/dimensions";
import type { SeatPose } from "../interior/gameRoom";
import { frameLot, localToWorld, localYawToWorld, worldToLocal } from "../interior/hqFrame";
import { GAME_FLOOR } from "./stations";

/** The sit clip's own seat height; the body is lowered by the difference. */
const CLIP_SEAT_Y = 0.47;
/** The sit clip leans back a little; this pulls the body onto the seat. */
const SIT_FORWARD = 0.06;
/** Where the body stands before sitting: this far in front of the seat. */
export const STAND_OUT = 0.36;
/** The step to the side, beside the chair, before and after. */
const SIDE_OUT = 0.7;
const WALK_PACE = 1.8;
const STEP_SPEED = 1.05;

export type SeatPhase = "off" | "walk" | "sit" | "seated" | "rise";

type Hold = { key: string; seat: SeatPose; side: [number, number]; phase: SeatPhase; t: number; walked: number };
let hold: Hold | null = null;
let locked = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export const seatState = (): { key: string | null; phase: SeatPhase } => ({ key: hold?.key ?? null, phase: hold?.phase ?? "off" });
export function onSeatChange(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** The point in front of a seat, HQ-local. */
export const standPoint = (s: SeatPose): [number, number] => [s.x + Math.sin(s.yaw) * STAND_OUT, s.z + Math.cos(s.yaw) * STAND_OUT];

/** Beside the chair, on the side nearer (x, z). */
export function sidePoint(s: SeatPose, from: [number, number]): [number, number] {
  const [sx, sz] = standPoint(s);
  const rx = Math.cos(s.yaw);
  const rz = -Math.sin(s.yaw);
  const side = (from[0] - sx) * rx + (from[1] - sz) * rz >= 0 ? 1 : -1;
  return [sx + rx * SIDE_OUT * side, sz + rz * SIDE_OUT * side];
}

/** Other reasons a game holds the body still (darts at the oche, bowling on the approach). */
const reasons = new Set<string>();

function lock(seatWants: boolean) {
  const on = seatWants || reasons.size > 0;
  if (on === locked) return;
  locked = on;
  playerControl.locked = on;
}

/** Holds (or lets go of) the player's keys for a game: WASD and mouse look stop. */
export function holdPlayer(reason: string, on: boolean): void {
  if (on) reasons.add(reason);
  else reasons.delete(reason);
  lock(hold !== null);
}

/** Walks to the seat and sits. A second call for the same key does nothing. */
export function sitAt(key: string, seat: SeatPose): void {
  if (hold?.key === key && hold.phase !== "rise") return;
  const at = worldToLocal(playerPose.x, playerPose.z);
  const side = sidePoint(seat, at);
  hold = { key, seat, side, phase: "walk", t: 0, walked: 0 };
  const pts = [side, standPoint(seat)].map(([x, z]) => {
    const [wx, wz] = localToWorld(x, z);
    return { x: wx, z: wz };
  });
  playerControl.walk = { points: pts, speed: WALK_PACE };
  lock(true);
  changed();
}

/** Stands up (or stops the walk there). */
export function standUp(): void {
  if (!hold) return;
  if (hold.phase === "walk") return dropSeat();
  if (hold.phase === "rise") return;
  hold = { ...hold, phase: "rise", t: hold.phase === "sit" ? SEAT_TIME * (1 - Math.min(hold.t / SEAT_TIME, 1)) : 0, walked: 0 };
  changed();
}

/** Lets go at once (left the floor, a teleport). */
export function dropSeat(): void {
  if (!hold) return;
  const wasBody = hold.phase !== "walk";
  if (hold.phase === "walk") playerControl.walk = null;
  hold = null;
  if (wasBody) playerControl.puppet = null;
  lock(false);
  changed();
}

function puppet(seat: SeatPose, u: number, clip: "sit" | "idle") {
  const [sx, sz] = standPoint(seat);
  const standPose: Pose = { x: sx, z: sz, yaw: seat.yaw, y: 0, sit: 0 };
  const seatPose: Pose = { x: seat.x, z: seat.z, yaw: seat.yaw, y: seat.seatY, sit: 1 };
  const p = seatBlend(standPose, seatPose, u);
  const [x, z] = localToWorld(p.x + Math.sin(p.yaw) * SIT_FORWARD * p.sit, p.z + Math.cos(p.yaw) * SIT_FORWARD * p.sit);
  return { x, z, yaw: localYawToWorld(p.yaw), y: floorY(GAME_FLOOR, frameLot().baseY) + p.y - CLIP_SEAT_Y * p.sit, clip };
}

/** One frame of the seat. */
export function stepSeat(rawDt: number): void {
  const h = hold;
  if (!h) return;
  const dt = Math.min(rawDt, 0.1);
  if (h.phase === "walk") {
    if (playerControl.walk !== null) return;
    hold = { ...h, phase: "sit", t: 0 };
    changed();
    return;
  }
  if (h.phase === "sit") {
    h.t += dt;
    const u = Math.min(h.t / SEAT_TIME, 1);
    playerControl.puppet = puppet(h.seat, u, u > 0.25 ? "sit" : "idle");
    if (u >= 1) {
      hold = { ...h, phase: "seated", t: 0 };
      releaseMouse(true);
      changed();
    }
    return;
  }
  if (h.phase === "seated") {
    playerControl.puppet = puppet(h.seat, 1, "sit");
    return;
  }
  // Rise, then step out to the side.
  h.t += dt;
  const u = Math.min(h.t / SEAT_TIME, 1);
  if (u < 1) {
    playerControl.puppet = puppet(h.seat, 1 - u, "idle");
    return;
  }
  const [sx, sz] = standPoint(h.seat);
  const [ox, oz] = h.side;
  const len = Math.hypot(ox - sx, oz - sz);
  h.walked = Math.min(h.walked + STEP_SPEED * dt, len);
  const k = len > 1e-6 ? h.walked / len : 1;
  const [wx, wz] = localToWorld(sx + (ox - sx) * k, sz + (oz - sz) * k);
  const yaw = len > 0.05 ? Math.atan2(ox - sx, oz - sz) : h.seat.yaw;
  playerControl.puppet = { x: wx, z: wz, yaw: localYawToWorld(yaw), y: floorY(GAME_FLOOR, frameLot().baseY), clip: k < 1 ? "walk" : "idle", speed: k < 1 ? STEP_SPEED : 0 };
  if (k >= 1) {
    dropSeat();
    if (modeStore.get() === "explore" && !hubUi.get().open) armMouseLook();
  }
}
