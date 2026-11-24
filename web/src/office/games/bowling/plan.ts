// The bowling lane's moving parts as plain numbers (spec game-room-play, C2), so the layer only
// draws: a pin's pose from a frame of the shared roll, the camera's plan through a roll (behind the
// bowler, after the ball to 60% of the lane, then on the pins until they settle), the pinsetter's
// keyframes and the ball return's path. Pure; HQ-local metres, heights above the floor.

import { LANE } from "../../../shared/net/games/bowling/lane";
import type { GameRoomLayout } from "../../interior/gameRoom";
import { room } from "../stations";
import { laneDir, laneToLocal, rightOf } from "./lane";

type Lane = GameRoomLayout["bowling"];
type V3 = [number, number, number];

// --- pins ----------------------------------------------------------------------------------------

/** A lying pin rests on its belly: a little short of a quarter turn. */
export const LYING_ANGLE = Math.PI / 2 - 0.08;

export type PinPose = {
  /** The pin's base on the floor (HQ-local, y above the floor). */
  pos: V3;
  /** The axis it tips about (horizontal, unit) and the angle: the top moves toward the fall. */
  axis: V3;
  angle: number;
};

/**
 * A pin at lane (x, y), tipped `tilt` (0 standing, 1 lying) toward the lane direction (fx, fy).
 * Turning up (0, 1, 0) about up x d by +angle moves it toward d.
 */
export function pinPose(x: number, y: number, tilt: number, fx: number, fy: number, b: Lane = room().bowling, lift = 0): PinPose {
  const [px, pz] = laneToLocal(x, y, b);
  let [dx, dz] = laneDir(fx, fy, b);
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) [dx, dz] = laneDir(0, 1, b);
  else [dx, dz] = [dx / l, dz / l];
  return { pos: [px, b.surfaceY + lift, pz], axis: [dz, 0, -dx], angle: Math.max(0, Math.min(1, tilt)) * LYING_ANGLE };
}

/** Where a pin's top ends up for a pose (for tests and the sweep): base + rotated (0, h, 0). */
export function pinTop(p: PinPose, h: number = LANE.pinHeight): V3 {
  const [ax, , az] = p.axis;
  // Rodrigues with v = (0, h, 0): v cos + (a x v) sin; a x (0,1,0) = (-az, 0, ax).
  const c = Math.cos(p.angle);
  const s = Math.sin(p.angle);
  return [p.pos[0] - az * h * s, p.pos[1] + h * c, p.pos[2] + ax * h * s];
}

// --- the camera ------------------------------------------------------------------------------------

/** Share of the lane the camera follows the ball to, then it holds on the pins. */
export const FOLLOW_SHARE = 0.6;
/** Held on the pins this long after the roll settles. */
export const HOLD_AFTER = 0.6;

export type Shot = { key: string; pos: V3; look: V3; dolly: number };

const at = (b: Lane, x: number, y: number, h: number): V3 => {
  const [px, pz] = laneToLocal(x, y, b);
  return [px, h, pz];
};

/**
 * Behind the bowler on the approach, looking down the lane. The overhead score screen leaves no
 * line over the bowler's head, so the camera stands off to the side the bowler is not on (the left
 * unless they stand well left), over the capping, and sees the pins past their shoulder.
 */
export const bowlShot = (b: Lane = room().bowling, stand = 0): Shot => {
  const side = stand < -0.08 ? 1 : -1;
  return { key: "bowl", pos: at(b, side * 0.8, -3.3, 1.85), look: at(b, 0, b.length * 0.72, 0.2), dolly: 0.9 };
};

/** Where a player waits for their ball: beside the approach, by the ball return, facing the lane. */
export function waitSpot(order: number, b: Lane = room().bowling): { x: number; z: number; yaw: number } {
  const [x, z] = laneToLocal(-2.0, -1.4 - 0.7 * order, b);
  const [rx, rz] = rightOf(b);
  return { x, z, yaw: Math.atan2(rx, rz) };
}

/** Close on the pin deck. */
export const pinsShot = (b: Lane = room().bowling): Shot => ({ key: "bowl-pins", pos: at(b, 0, b.length - 3.1, 1.2), look: at(b, 0, b.length + 0.45, 0.18), dolly: 0.8 });

/** Behind the ball, part way down the lane. */
export const followShot = (bx: number, by: number, b: Lane = room().bowling): Shot => ({
  key: "bowl-follow",
  pos: at(b, bx * 0.4, by - 3.1, 1.3),
  look: at(b, bx * 0.6, by + 4, 0.12),
  dolly: 0.35,
});

/**
 * The camera at `t` seconds into a roll: `follow` while the ball is short of 60% of the lane,
 * `hold` on the pins until `settle` (when the roll's last frame plays) plus 0.6 s, then `done`.
 * `ball(t)` gives the ball's lane (x, y) at a time.
 */
export function cameraPlan(t: number, ball: (t: number) => [number, number], settle: number, b: Lane = room().bowling): { mode: "follow" | "hold" | "done"; shot: Shot | null } {
  if (t > settle + HOLD_AFTER) return { mode: "done", shot: null };
  const [bx, by] = ball(t);
  if (by < FOLLOW_SHARE * b.length) return { mode: "follow", shot: followShot(bx, Math.max(0, by), b) };
  return { mode: "hold", shot: pinsShot(b) };
}

// --- the pinsetter -------------------------------------------------------------------------------

export const SWEEP_DOWN = 0.4;
export const CLEAR = 0.6;
export const LIFT = 0.5;
export const SET_DOWN = 0.5;
/** How high the standing pins are lifted while the deck is cleared. */
export const LIFT_HEIGHT = 0.3;
/** The sweep bar at rest (inside the housing, behind the masking unit) and at work. */
export const BAR = { restY: LANE.length + 1.05, restH: 0.95, frontY: LANE.length - 0.3, pitY: LANE.length + 1.2, height: 0.12 } as const;
/** The deck's underside: up in the housing, and on the pin tops. */
export const DECK = { up: 0.95, onPins: LANE.pinHeight + 0.01 } as const;

export type Setter = {
  /** The sweep bar's lane y and its bottom's height above the lane. */
  barY: number;
  barH: number;
  /** The deck's underside above the lane. */
  deckH: number;
  /** How far the held pins are lifted (standing reset). */
  held: number;
  /** 0..1 through the clear: fallen pins ahead of the bar are pushed, gone at 1. */
  clear: number;
  /** A full rack hangs under the deck (full reset), shown from `rack` on. */
  rack: boolean;
  done: boolean;
};

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const lerp = (a: number, b: number, u: number) => a + (b - a) * ease(u);

/** Total time of a pinsetter cycle. */
export const setterTime = (reset: "full" | "standing"): number => (reset === "full" ? SWEEP_DOWN + CLEAR + LIFT + SET_DOWN : LIFT + CLEAR + SET_DOWN + 0.4);

/**
 * The pinsetter at `t` seconds after the pins settled.
 *  standing: the deck comes down and lifts the standing pins (0.5 s) while the bar drops in front
 *            of the deck (0.4 s); the bar clears the fallen pins into the pit (0.6 s); the deck sets
 *            the pins back (0.5 s) as the bar goes home; the deck goes up (0.4 s).
 *  full:     the bar drops (0.4 s) and clears every pin (0.6 s); the deck brings a full rack down
 *            (0.5 s) and sets it, going back up (0.5 s).
 */
export function pinsetterAt(t: number, reset: "full" | "standing"): Setter {
  const total = setterTime(reset);
  if (reset === "full") {
    const a = SWEEP_DOWN;
    const c = a + CLEAR;
    const d = c + LIFT;
    const bar = t < a ? { y: lerp(BAR.restY, BAR.frontY, t / a), h: lerp(BAR.restH, 0.004, t / a) } : t < c ? { y: lerp(BAR.frontY, BAR.pitY, (t - a) / CLEAR), h: 0.004 } : { y: lerp(BAR.pitY, BAR.restY, (t - c) / (total - c)), h: lerp(0.004, BAR.restH, (t - c) / (total - c)) };
    const deckH = t < c ? DECK.up : t < d ? lerp(DECK.up, DECK.onPins, (t - c) / LIFT) : lerp(DECK.onPins, DECK.up, (t - d) / SET_DOWN);
    // The rack hangs under the deck while it comes down, then stands.
    return { barY: bar.y, barH: bar.h, deckH, held: t >= c && t < d ? deckH - DECK.onPins : 0, clear: t < a ? 0 : Math.min(1, (t - a) / CLEAR), rack: t >= c, done: t >= total };
  }
  const c0 = LIFT;
  const c1 = c0 + CLEAR;
  const s1 = c1 + SET_DOWN;
  const deckH = t < LIFT * 0.5 ? lerp(DECK.up, DECK.onPins, t / (LIFT * 0.5)) : t < c0 ? DECK.onPins + LIFT_HEIGHT * ease((t - LIFT * 0.5) / (LIFT * 0.5)) : t < c1 ? DECK.onPins + LIFT_HEIGHT : t < s1 ? DECK.onPins + LIFT_HEIGHT * (1 - ease((t - c1) / SET_DOWN)) : lerp(DECK.onPins, DECK.up, (t - s1) / (total - s1));
  const bar = t < SWEEP_DOWN ? { y: lerp(BAR.restY, BAR.frontY, t / SWEEP_DOWN), h: lerp(BAR.restH, 0.004, t / SWEEP_DOWN) } : t < c0 ? { y: BAR.frontY, h: 0.004 } : t < c1 ? { y: lerp(BAR.frontY, BAR.pitY, (t - c0) / CLEAR), h: 0.004 } : { y: lerp(BAR.pitY, BAR.restY, (t - c1) / (total - c1)), h: lerp(0.004, BAR.restH, (t - c1) / (total - c1)) };
  return { barY: bar.y, barH: bar.h, deckH, held: t < s1 ? Math.max(0, deckH - DECK.onPins) : 0, clear: t < c0 ? 0 : Math.min(1, (t - c0) / CLEAR), rack: false, done: t >= total };
}

// --- the ball return -----------------------------------------------------------------------------

/** The ball comes back this long after the roll starts, and takes this long to roll to rest. */
export const RETURN_AFTER = 3;
export const RETURN_ROLL = 1.3;
/** The ball's centre on the return's rails, above the floor. */
export const RETURN_BALL_Y = 0.62 + Math.sqrt(LANE.ballRadius * LANE.ballRadius - 0.065 * 0.065);

/** The returning ball at `t` seconds after it shows (null before): up out of the hood, then rolling to its rest. */
export function returnAt(t: number, b: Lane = room().bowling): { pos: V3; turned: number } | null {
  if (t < 0) return null;
  const rest = b.ballReturn;
  // The hood's mouth: 0.8 m along the track from the resting point, toward the pins.
  const mouth: [number, number] = [rest.x + b.down.x * 0.8, rest.z + b.down.z * 0.8];
  const rise = 0.35;
  if (t < rise) {
    const u = ease(t / rise);
    return { pos: [mouth[0], RETURN_BALL_Y - 0.2 * (1 - u), mouth[1]], turned: 0 };
  }
  const u = Math.min(1, (t - rise) / RETURN_ROLL);
  const k = 1 - (1 - u) * (1 - u);
  const x = mouth[0] + (rest.x - mouth[0]) * k;
  const z = mouth[1] + (rest.z - mouth[1]) * k;
  return { pos: [x, RETURN_BALL_Y, z], turned: (0.8 * k) / LANE.ballRadius };
}
