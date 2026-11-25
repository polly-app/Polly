// The helicopter's part of the title screen's film, as plain functions of time: where the
// helicopter is, how it sits in the air, what its rotor and door do, and where the camera stands
// and looks. Cinematic.tsx plays them; the tests check the flight (no ground contact before the
// pad, a soft touchdown, the camera clear of the ground).
//
//   flyover  high over the sea off the pad's side of the island, the whole island ahead: the
//            helicopter comes in over the camera from behind and runs on toward the island,
//            weaving gently and slowing as it goes
//   landing  low at the pad's front-left corner: in on a straight glide path from over the trees,
//            flaring nose-up as it slows, a moment's hover, then set down on the skids, which give
//            a little and settle
//   exit     beside the cabin, rotor slowing: the sliding door opens and the passenger (the player)
//            turns to the doorway, steps down and walks out ahead of the tail, past the camera

import { Vector3 } from "three";
import { HELIPAD_AT, HELIPAD_YAW, helipadTop } from "../world/helipadSite";
import { CABIN, cabinToWorld, type HeliPose, parkedPose } from "../heli/heliState";

export type Shot = { pos: Vector3; look: Vector3 };

const clamp01 = (k: number) => Math.min(Math.max(k, 0), 1);
const smooth = (a: number, b: number, k: number) => {
  const t = clamp01((k - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const G = 9.81;

/** Unit vectors on the ground: `a` along the final approach (out at sea toward the pad and on to the HQ), `l` its left. */
function approach() {
  const ax = Math.sin(HELIPAD_YAW);
  const az = Math.cos(HELIPAD_YAW);
  return { ax, az, lx: az, lz: -ax };
}

// ---------------------------------------------------------------------------------------------
// Flyover

export const FLYOVER_TIME = 7.5;
/** The flyover camera: this far out from the island's centre (beyond the pad), and this high. */
const FLY_CAM_OUT = 385;
const FLY_CAM_UP = 132;

/**
 * The flyover: the helicopter starts above and behind the camera and passes over it toward the
 * island, weaving in a long, shallow S (banking into each turn), easing off its speed and coming
 * down toward the pad. The camera holds while it passes, then picks up and follows it in, high
 * behind, so it stays large in the frame while the island opens out below.
 */
export function flyover(t: number, heli: HeliPose, cam: Shot): void {
  const { ax, az, lx, lz } = approach();
  const k = clamp01(t / FLYOVER_TIME);
  // Where the camera starts: over the sea on the approach line, a little to its right.
  const ox = HELIPAD_AT.x - ax * (FLY_CAM_OUT - 120) - lx * 18;
  const oz = HELIPAD_AT.z - az * (FLY_CAM_OUT - 120) - lz * 18;

  // Along the approach from there: from 25 m behind the camera, 38 m/s easing to 18 m/s (the
  // landing shot picks it up 62 m out at about that speed).
  const v0 = 38;
  const v1 = 18;
  const along = -25 + v0 * t + ((v1 - v0) / (2 * FLYOVER_TIME)) * t * t;
  const speed = v0 + ((v1 - v0) / FLYOVER_TIME) * t;
  // A shallow S across the line, settling onto it by the end: offset, rate and acceleration (for the bank).
  const sideAt = (u: number) => 8 * Math.sin(((Math.PI * 2 * 0.75) / FLYOVER_TIME) * u) * (1 - clamp01(u / FLYOVER_TIME));
  const h = 1 / 60;
  const side = sideAt(t);
  const sideV = (sideAt(t + h) - sideAt(t - h)) / (2 * h);
  const sideA = (sideAt(t + h) - 2 * side + sideAt(t - h)) / (h * h);
  // Starts just over the camera and comes down toward the pad, ending 26 m up and 80 m short of it.
  const alt = lerp(FLY_CAM_UP + 7, helipadTop() + 26, k * k * (3 - 2 * k) * 0.7 + k * 0.3);
  // On the pad's approach line (the camera starts off it, to its right).
  heli.x = ox + lx * 18 + ax * along + lx * side;
  heli.z = oz + lz * 18 + az * along + lz * side;
  heli.y = alt;
  heli.yaw = HELIPAD_YAW + Math.atan2(sideV, speed);
  // Nose down in cruise, less as it slows; banked into the turn (left side down turning left).
  heli.pitch = -0.11 + 0.04 * k;
  heli.roll = Math.atan2(sideA, G) * 1.4;
  heli.rotor = 1;
  heli.door = 0;
  heli.lights = true;
  heli.pilot = true;
  heli.wash = 0;

  // The camera: still while the helicopter passes close overhead, then after it, settling 32 m
  // behind and 9 m above it.
  const chase = smooth(1.2, 3.4, t);
  const camAlong = Math.max(0, along - 32) * chase;
  // It starts 18 m right of the line; chasing, it comes in behind, a little to the right, and
  // follows half of the helicopter's weave.
  const camSide = 18 + (-12 - side * 0.5) * chase;
  cam.pos.set(ox + lx * (18 - camSide) + ax * camAlong, lerp(FLY_CAM_UP, alt + 9, chase), oz + lz * (18 - camSide) + az * camAlong);
  // At first it looks out over the whole island; once the helicopter is out ahead it looks past
  // it, ahead and down, so the helicopter sits low in the frame with the island before it.
  const island = new Vector3(HELIPAD_AT.x * 0.35, 30, HELIPAD_AT.z * 0.35);
  const ahead = new Vector3(heli.x + ax * 90, heli.y - 34, heli.z + az * 90);
  cam.look.copy(island).lerp(ahead, smooth(1.0, 3.4, t));
}

/** The flyover's opening view of the island without the helicopter (behind the loading bar): a slow push in. */
export function overview(t: number, cam: Shot): void {
  const { ax, az, lx, lz } = approach();
  const k = smooth(0, 1, clamp01(t / FLYOVER_TIME));
  const back = FLY_CAM_OUT - 120 - 30 * k;
  cam.pos.set(HELIPAD_AT.x - ax * back - lx * 18, FLY_CAM_UP - 6 * k, HELIPAD_AT.z - az * back - lz * 18);
  cam.look.set(HELIPAD_AT.x * 0.35, 30, HELIPAD_AT.z * 0.35);
}

// ---------------------------------------------------------------------------------------------
// Landing

/** The approach: from this far out and this high (skids above the pad), slowing to a hover. */
const APPROACH_FROM = 62;
const APPROACH_HEIGHT = 24;
const APPROACH_TIME = 5.0;
/** The hover before setting down: skids this high, for this long. */
const HOVER_HEIGHT = 1.2;
const HOVER_TIME = 0.6;
const SETDOWN_TIME = 2.2;
/** After touchdown: the skids give and settle. */
const SETTLE_TIME = 1.0;
export const LANDING_TIME = APPROACH_TIME + HOVER_TIME + SETDOWN_TIME + SETTLE_TIME + 0.4;

/** Height of the skids above the pad during the landing (0 on the pad). */
export function landingHeight(t: number): number {
  if (t < APPROACH_TIME) {
    const k = t / APPROACH_TIME;
    // On a straight glide path to the hover point: the height goes with the distance left.
    return HOVER_HEIGHT + (APPROACH_HEIGHT - HOVER_HEIGHT) * (1 - k) * (1 - k);
  }
  const h = t - APPROACH_TIME;
  if (h < HOVER_TIME) return HOVER_HEIGHT + 0.05 * Math.sin((h / HOVER_TIME) * Math.PI);
  const s = h - HOVER_TIME;
  if (s < SETDOWN_TIME) {
    // Down gently: from rest, under a metre a second at most, easing right off for the last few
    // centimetres (the curve (1 - k)^3 (1 + 3k) leaves and arrives with no speed).
    const k = s / SETDOWN_TIME;
    return HOVER_HEIGHT * (1 - k) ** 3 * (1 + 3 * k);
  }
  // On the skids: they give a few centimetres, then spring back and settle.
  const g = s - SETDOWN_TIME;
  return -0.035 * Math.exp(-g * 5) * Math.sin(Math.min(g, SETTLE_TIME) * 9 + 0.2) * (g < SETTLE_TIME ? 1 : 0);
}

/** The landing: in from over the trees along the final approach, flare, hover, set down. */
export function landing(t: number, heli: HeliPose, cam: Shot): void {
  const { ax, az, lx, lz } = approach();
  const top = helipadTop();
  const k = clamp01(t / APPROACH_TIME);
  // Distance still to go, at a steady deceleration (from 2 * FROM / TIME m/s to rest).
  const left = APPROACH_FROM * (1 - k) * (1 - k);
  // A touch of drift in the hover, as it is held over the spot.
  const h = Math.max(t - APPROACH_TIME, 0);
  const drift = h > 0 && h < HOVER_TIME + SETDOWN_TIME ? 0.12 * Math.sin(h * 2.3) * (1 - smooth(0, HOVER_TIME + SETDOWN_TIME, h)) : 0;
  heli.x = HELIPAD_AT.x - ax * left + lx * drift;
  heli.z = HELIPAD_AT.z - az * left + lz * drift;
  heli.y = top + landingHeight(t);
  heli.yaw = HELIPAD_YAW + 0.05 * (1 - smooth(0.2, 1, k));
  // Nose a little down coming in, up through the flare while it slows, level for the hover.
  const flare = smooth(0.08, 0.45, k) * (1 - smooth(0.72, 1, k));
  heli.pitch = -0.06 * (1 - smooth(0, 0.25, k)) + 0.15 * flare + (h > 0 && h < HOVER_TIME ? 0.01 * Math.sin(h * 4) : 0);
  heli.roll = 0.02 * Math.sin(t * 0.9) * (1 - smooth(APPROACH_TIME, APPROACH_TIME + HOVER_TIME + SETDOWN_TIME, t));
  const down = APPROACH_TIME + HOVER_TIME + SETDOWN_TIME;
  // Once down, the engine is brought back toward idle.
  heli.rotor = 1 - 0.12 * smooth(down, down + 1.2, t);
  heli.door = 0;
  heli.lights = true;
  heli.pilot = true;
  heli.wash = clamp01(1 - (heli.y - top) / 14) * heli.rotor;

  // The camera: low off the pad's front-left corner, as if standing at its edge, creeping in as
  // the helicopter comes down; it looks at the helicopter, a little above its middle.
  const e = smooth(0, 1, clamp01(t / LANDING_TIME));
  const along = 15.5 - 4 * e;
  const out = 13 - 3 * e;
  cam.pos.set(HELIPAD_AT.x + ax * along + lx * out, top + 1.45 + 0.1 * (1 - e), HELIPAD_AT.z + az * along + lz * out);
  cam.look.set(heli.x, heli.y + 1.55, heli.z);
}

// ---------------------------------------------------------------------------------------------
// Exit

export const EXIT_TIME = 9.2;
/** When the door starts opening, and how long it takes. */
const DOOR_AT = 1.0;
const DOOR_TIME = 1.0;
/** Seated until this, then the turn to the doorway, then standing and stepping down. */
const TURN_AT = 2.3;
const TURN_TIME = 0.8;
const STAND_TIME = 0.9;
export const WALK_AT = TURN_AT + TURN_TIME + STAND_TIME;

export type Passenger = { x: number; y: number; z: number; yaw: number; clip: "sit" | "idle" };

/** The parked helicopter of the exit shot: on the pad, rotor slowing, door opening. */
export function exitHeli(t: number, heli: HeliPose): void {
  parkedPose(heli);
  heli.rotor = 0.86 - 0.36 * smooth(0, EXIT_TIME, t);
  heli.door = smooth(DOOR_AT, DOOR_AT + DOOR_TIME, t);
  heli.lights = true;
  heli.pilot = true;
  heli.wash = heli.rotor * 0.55;
}

/** Where the passenger is until the walk begins (world space; feet height `y`). */
export function passenger(t: number, heli: HeliPose, out: Passenger): Passenger {
  const seat = CABIN.rearSeat;
  const sill = CABIN.sill;
  const step = CABIN.out;
  let x: number = seat.x;
  let y: number = seat.y;
  let z: number = seat.z;
  let turn = 0;
  let clip: Passenger["clip"] = "sit";
  if (t >= TURN_AT) {
    // Swing round to the doorway and slide out onto the sill, legs out.
    const k = smooth(TURN_AT, TURN_AT + TURN_TIME, t);
    x = lerp(seat.x, sill.x, k);
    y = lerp(seat.y, sill.y, k);
    z = lerp(seat.z, sill.z, k);
    turn = k;
  }
  if (t >= TURN_AT + TURN_TIME) {
    // Up and down onto the pad: the cross-fade out of the sit clip is the rise.
    const k = smooth(TURN_AT + TURN_TIME, WALK_AT, t);
    x = lerp(sill.x, step.x, k);
    z = lerp(sill.z, step.z, k);
    // Down in a short arc: most of the drop in the second half, as the weight comes onto the leg.
    y = lerp(sill.y, step.y, k * k);
    clip = "idle";
  }
  const w = cabinToWorld(heli, x, y, z);
  out.x = w.x;
  out.y = w.y;
  out.z = w.z;
  // Facing forward in the seat, then out to the left (the door side).
  out.yaw = heli.yaw + (Math.PI / 2) * turn;
  out.clip = clip;
  return out;
}

/** The walk out: from beside the door, forward of the tail and clear of the rotor, past the camera. */
export function exitRoute(heli: HeliPose): { x: number; z: number }[] {
  const s = CABIN.out;
  return [
    [s.x, s.z],
    [2.8, 2.4],
    [4.6, 4.9],
    [5.9, 8.2],
    [6.4, 11.6],
  ].map(([x, z]) => {
    const w = cabinToWorld(heli, x, 0, z);
    return { x: w.x, z: w.z };
  });
}

/** The exit's camera: in front of the cabin's left side, at eye height, turning to follow the passenger out. */
export function exitCamera(t: number, heli: HeliPose, who: { x: number; y: number; z: number }, cam: Shot): void {
  const e = smooth(0, 1, clamp01(t / EXIT_TIME));
  const p = cabinToWorld(heli, 8.4 + 0.5 * e, 1.55, 6.8 + 0.4 * e);
  cam.pos.set(p.x, p.y, p.z);
  const door = cabinToWorld(heli, 1.05, 1.2, 1.2);
  const k = smooth(WALK_AT - 0.6, WALK_AT + 1.6, t);
  cam.look.set(lerp(door.x, who.x, k), lerp(door.y, who.y + 1.35, k), lerp(door.z, who.z, k));
}
