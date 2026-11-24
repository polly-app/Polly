// Darts in the Game Room's frame (spec game-room-play, C2): where a board point is on the floor,
// where a pointer's ray meets the board, and a dart's flight from the hand to the board. Pure
// numbers, HQ-local metres with y above the floor, so the tests need no scene.
//
// Board frame (shared rules, darts/board.ts): metres from the bull, +x to the thrower's right,
// +y up, 20 at the top. The board faces its yaw (0 faces +z), so a thrower looks along -facing and
// their right is (cos yaw, -sin yaw) in (x, z).

import type { GameRoomLayout } from "../../interior/gameRoom";

export type V3 = [number, number, number];
type Board = GameRoomLayout["darts"]["board"];
type Oche = GameRoomLayout["darts"]["oche"];

/** Seconds from the hand to the board. */
export const FLIGHT_S = 0.25;
/** The arc's rise at mid flight (metres). */
export const ARC = 0.09;
/** After a turn's last dart lands, the darts stay this long, then are pulled. */
export const PULL_AFTER = 1.2;
export const PULL_S = 0.45;
/** The landing wobble. */
export const BOUNCE_S = 0.14;
/** A dart this far from the bull misses the cabinet and drops to the floor. */
export const CABINET_R = 0.3;
/** How deep a dart's point sits in the sisal. */
export const STICK_DEPTH = 0.012;
export const DROP_S = 0.35;

/** A board point (board frame) on the board's face, HQ-local. */
export function boardToLocal(b: Board, at: readonly [number, number], out = 0): V3 {
  const rx = Math.cos(b.yaw);
  const rz = -Math.sin(b.yaw);
  const fx = Math.sin(b.yaw);
  const fz = Math.cos(b.yaw);
  return [b.x + rx * at[0] + fx * out, b.y + at[1], b.z + rz * at[0] + fz * out];
}

/** An HQ-local point as a board point (dropping the depth). */
export function localToBoard(b: Board, p: readonly [number, number, number]): [number, number] {
  const dx = p[0] - b.x;
  const dz = p[2] - b.z;
  return [dx * Math.cos(b.yaw) - dz * Math.sin(b.yaw), p[1] - b.y];
}

/** Where a ray (HQ-local origin and direction) meets the board's face, in board coords; null if it does not (away or parallel). */
export function rayToBoard(b: Board, o: readonly [number, number, number], d: readonly [number, number, number]): [number, number] | null {
  const n: V3 = [Math.sin(b.yaw), 0, Math.cos(b.yaw)];
  const den = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
  if (Math.abs(den) < 1e-6) return null;
  const t = ((b.x - o[0]) * n[0] + (b.y - o[1]) * n[1] + (b.z - o[2]) * n[2]) / den;
  if (t <= 0) return null;
  return localToBoard(b, [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]);
}

/** A point by the oche: `right` metres to the thrower's right, `back` behind the line. */
export function ochePoint(o: Oche, right: number, back: number): [number, number] {
  // The thrower faces the oche's yaw (toward the board): right is (-cos, sin), back is -facing.
  return [o.x - Math.cos(o.yaw) * right - Math.sin(o.yaw) * back, o.z + Math.sin(o.yaw) * right - Math.cos(o.yaw) * back];
}

/** The thrower's hand at the oche: a little right of the line's middle, at shoulder height. */
export function handPoint(o: Oche): V3 {
  const [x, z] = ochePoint(o, 0.3, 0.05);
  return [x, 1.58, z];
}

/** Where a throwing player stands, and where one waits for their turn (HQ-local x, z). */
// Far enough right of the camera (just left of the middle) that the thrower stays out of its view.
export const throwSpot = (o: Oche): [number, number] => ochePoint(o, 0.38, 0.14);
export const waitSpot = (o: Oche): [number, number] => ochePoint(o, 1.0, 0.85);

/** Off the cabinet: the dart drops. */
export const drops = (at: readonly [number, number]): boolean => Math.hypot(at[0], at[1]) > CABINET_R;

/** The flight at u (0 hand, 1 board): position, and the unit direction of travel. */
export function flightAt(from: V3, to: V3, u: number): { p: V3; dir: V3 } {
  const k = Math.min(1, Math.max(0, u));
  const lift = ARC * 4 * k * (1 - k);
  const p: V3 = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k + lift, from[2] + (to[2] - from[2]) * k];
  const dLift = ARC * 4 * (1 - 2 * k);
  const d: V3 = [to[0] - from[0], to[1] - from[1] + dLift, to[2] - from[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  return { p, dir: [d[0] / len, d[1] / len, d[2] / len] };
}
