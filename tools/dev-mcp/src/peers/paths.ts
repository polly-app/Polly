// Where a bot is going and how fast (spec dev-mcp, requirement 9.3, design "Bots").
//
// Movement is a straight line at walking speed between path points, in world metres on the x/z
// plane; y stays as given. A floor change is a lift ride: the bot stands still for the ride, then
// its space changes. No collision: a bot walks through walls (the server never checks them).

import { HQ_FRAME, wrapAngle } from "@polly/net";

/** The player's walking speed (web/src/office/explore/constants.ts WALK_SPEED). */
export const WALK_SPEED = 3.3;
/** Running, for `run: true` walks. */
export const RUN_SPEED = 6.5;
/** How long a lift ride takes before the bot's floor changes. */
export const LIFT_RIDE_MS = 1500;

export type XZ = [number, number];

/** A walk in progress: legs from point to point, timed from `startedAt`. */
export type Walk = { from: XZ; points: XZ[]; speed: number; startedAt: number };

export type WalkPose = { x: number; z: number; yaw: number; moving: boolean; done: boolean };

/** Facing for a step along (dx, dz): 0 faces +z, the same as the office's player yaw. */
export const yawOf = (dx: number, dz: number, fallback: number): number => (Math.abs(dx) + Math.abs(dz) < 1e-6 ? fallback : wrapAngle(Math.atan2(dx, dz)));

/** Total length of a walk, metres. */
export function walkLength(w: Pick<Walk, "from" | "points">): number {
  let len = 0;
  let at = w.from;
  for (const p of w.points) {
    len += Math.hypot(p[0] - at[0], p[1] - at[1]);
    at = p;
  }
  return len;
}

/** Where a walk has got to at `now`, and which way the bot faces. */
export function walkPose(w: Walk, now: number, lastYaw: number): WalkPose {
  let left = Math.max(0, ((now - w.startedAt) / 1000) * w.speed);
  let at = w.from;
  let yaw = lastYaw;
  for (const p of w.points) {
    const dx = p[0] - at[0];
    const dz = p[1] - at[1];
    const len = Math.hypot(dx, dz);
    yaw = yawOf(dx, dz, yaw);
    if (left < len) {
      const f = left / len;
      return { x: at[0] + dx * f, z: at[1] + dz * f, yaw, moving: true, done: false };
    }
    left -= len;
    at = p;
  }
  return { x: at[0], z: at[1], yaw, moving: false, done: true };
}

// --- The HQ frame (shared/net/meeting.ts hqLocal, inverted) --------------------------------------

const C = Math.cos(HQ_FRAME.ry);
const S = Math.sin(HQ_FRAME.ry);

/** HQ-local (x, z) to world (x, z). */
export function hqWorld(x: number, z: number): XZ {
  return [HQ_FRAME.x + C * x + S * z, HQ_FRAME.z - S * x + C * z];
}

/** A facing in the HQ frame as a world facing. */
export const hqYaw = (yaw: number): number => wrapAngle(yaw + HQ_FRAME.ry);

// --- The Meeting floor (web/src/office/interior/meetingFloor.ts) ---------------------------------
// shortcut: these copy meetingFloor.ts (TABLE, SEAT_RADIUS, SEAT_APPROACH_RADIUS, seatAngle), which
// pulls in the whole floor layout; import it instead if the table moves or the layout becomes pure.

const TABLE_Z = 8.0;
const SEAT_RADIUS = 3.05;
const SEAT_APPROACH_RADIUS = 4.6;
const seatAngle = (id: number): number => ((id + 0.5) * 2 * Math.PI) / 12;

/** Seat `id` (1 to 11) in the world, with the facing of someone sitting in it. */
export function seatPose(id: number): { x: number; z: number; yaw: number } {
  const a = seatAngle(id);
  const [x, z] = hqWorld(SEAT_RADIUS * Math.sin(a), TABLE_Z + SEAT_RADIUS * Math.cos(a));
  return { x, z, yaw: hqYaw(a + Math.PI) };
}

/** The point behind seat `id`'s chair where a walk ends before sitting down. */
export function seatApproach(id: number): XZ {
  const a = seatAngle(id);
  return hqWorld(SEAT_APPROACH_RADIUS * Math.sin(a), TABLE_Z + SEAT_APPROACH_RADIUS * Math.cos(a));
}

/** A standing spot inside the meeting hall (HQ-local (0, 14), between the table and the glass). */
export const HALL_SPOT: XZ = hqWorld(0, 14);
/** A spot on the Meeting floor outside the hall (east of its slat screens). */
export const OUTSIDE_HALL: XZ = hqWorld(9.5, 8);
/** Where a bot starts: the HQ lobby (level 0), HQ-local (0, 12), spread sideways by index. */
export const lobbySpot = (i: number): XZ => hqWorld(((i % 7) - 3) * 1.2, 12);
