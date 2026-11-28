// Where a person sits at the round table, walks to, and stands up to; and the seated views. Pure:
// no React, Three.js or DOM imports. HQ-local metres on the Meeting floor (interior/meetingFloor.ts).

import { DISC, MEETING_HALL, MEETING_SCREENS, MEETING_SEATS, SEATED_HEAD_TOP, seatApproach, TABLE } from "../interior/meetingFloor";
import { findPath, roundCorners } from "../interior/nav";
import type { FloorLayout, MeetingScreen } from "../interior/types";
import type { UserSeat } from "../talk/talkPlaces";
import { theaterShot } from "../voice/theaterShot";

type Point = [number, number];

/** The meeting chair's seat height (the guest chair's model), metres. */
export const MEETING_SEAT_Y = 0.47;
/** Standing up, the body ends this far from the table's centre: just behind the chair's back. */
export const STAND_RADIUS = 3.6;
/** Where a joiner walks first, inside the hall past the west doorway, while the room picks a seat. */
export const HALL_ENTRY: Point = [-3.15, 2.6];

/** A person's walk keeps this clear of chairs and walls where it can (the nav default is tighter, for agents). */
export const WALK_MARGIN = 0.5;

/**
 * A person's walk from `from` to `to`: wide of the furniture where the floor allows it (else the
 * agents' tighter path), corners rounded so the body turns in a curve, not on the spot. `then`
 * are points walked after `to` (from behind the chair's approach to just behind its back). Null
 * when there is no way.
 */
export function personPath(layout: FloorLayout, from: Point, to: Point, then: readonly Point[] = []): Point[] | null {
  const path = findPath(layout, from, to, WALK_MARGIN) ?? findPath(layout, from, to);
  return path ? roundCorners(layout, [...path, ...then]) : null;
}

/** A meeting seat as a user seat: sits facing the table, stands behind the chair, steps out behind it. */
export function userSeatFor(id: number): UserSeat {
  const s = MEETING_SEATS[id];
  const dx = s.x - TABLE.x;
  const dz = s.z - TABLE.z;
  const d = Math.hypot(dx, dz) || 1;
  const stand: Point = [TABLE.x + (dx / d) * STAND_RADIUS, TABLE.z + (dz / d) * STAND_RADIUS];
  return { x: s.x, z: s.z, yaw: s.yaw, seatY: MEETING_SEAT_Y, stand, out: seatApproach(s) };
}

// --- Camera discs ---------------------------------------------------------------------------------

/** The gap between the top of a head and the bottom of a camera disc, and the disc's size (metres). */
export const DISC_GAP = DISC.gap;
export const DISC_SIZE = DISC.diameter;
/** Away from the table, the disc eases to the head bubble's size. */
export const DISC_AWAY_SIZE = 0.56;
/** How far from their seat a person may stand before their disc shrinks. */
export const DISC_NEAR_SEAT = 1.5;
/** The head bone's origin sits this far under the top of the head (Rocketbox characters). */
export const HEAD_BONE_TO_TOP = 0.14;

/** A disc's centre height above the floor for a head top at `headTop`. Seated, its top is `DISC_TOP_SEATED`. */
export const discCentreY = (headTop: number, size = DISC_SIZE): number => headTop + DISC_GAP + size / 2;
export const SEATED_DISC_TOP = discCentreY(SEATED_HEAD_TOP) + DISC_SIZE / 2;

// --- Seated views -----------------------------------------------------------------------------------

export type Shot = { pos: [number, number, number]; look: [number, number, number] };

/**
 * The table view from seat `id`: from just behind and above the seated person's head, looking
 * across the table's middle, so the people across, their discs and the screens behind them are in
 * frame, with the near edge of the table at the bottom.
 */
export function tableShot(id: number): Shot {
  const s = MEETING_SEATS[id];
  const dx = s.x - TABLE.x;
  const dz = s.z - TABLE.z;
  const d = Math.hypot(dx, dz) || 1;
  const back = 1.25;
  const pos: [number, number, number] = [s.x + (dx / d) * back, 2.42, s.z + (dz / d) * back];
  return { pos, look: [TABLE.x - (dx / d) * 1.7, 1.42, TABLE.z - (dz / d) * 1.7] };
}

/** In full view, the people across sit this far down the frame (normalised, 1 is the bottom edge). */
export const FACES_BAND = 0.62;

/**
 * The full view's room shot from seat `id` (spec meeting-screens): from the table view's place, but
 * tilted up so the camera discs of the people across sit low in the frame, in the band the full
 * view leaves clear under it (`band` of the half-height below the middle; `vfov` in radians).
 */
export function facesShot(id: number, vfov: number, band = FACES_BAND): Shot {
  const t = tableShot(id);
  const s = MEETING_SEATS[(id + MEETING_SEATS.length / 2) % MEETING_SEATS.length];
  const discY = SEATED_DISC_TOP - DISC_SIZE / 2;
  const dx = s.x - t.pos[0];
  const dz = s.z - t.pos[2];
  const across = Math.hypot(dx, dz) || 1;
  const pitch = Math.atan2(discY - t.pos[1], across) + Math.atan(band * Math.tan(vfov / 2));
  const reach = 6;
  return {
    pos: t.pos,
    look: [t.pos[0] + (dx / across) * Math.cos(pitch) * reach, t.pos[1] + Math.sin(pitch) * reach, t.pos[2] + (dz / across) * Math.cos(pitch) * reach],
  };
}

/**
 * Theater view of a screen: straight in front of it on its axis, far enough back that the whole
 * picture fits the view with a small margin (`vfov` in radians, `aspect` width over height).
 */
export function screenShot(screen: MeetingScreen, vfov: number, aspect: number, margin = 1.1): Shot {
  return theaterShot(screen, vfov, aspect, margin);
}

export const screenByNumber = (n: 1 | 2 | 3 | 4): MeetingScreen => MEETING_SCREENS.find((s) => s.n === n)!;

/** HQ-local (x, z) is inside the hall's rect (the room's own check is `inMeetingHall`). */
export const inHall = (x: number, z: number): boolean => x >= MEETING_HALL.x0 && x <= MEETING_HALL.x1 && z >= MEETING_HALL.z0 && z <= MEETING_HALL.z1;

// --- The hall's doorways ----------------------------------------------------------------------------

/** The three ways into the hall: two from the foyer either side of the green wall, one from the huddle corner. HQ-local segments. */
export const HALL_DOORWAYS: readonly (readonly [number, number, number, number])[] = [
  [-3.95, 1.0, -2.35, 1.0],
  [2.35, 1.0, 3.95, 1.0],
  [6.8, 12.9, 6.8, 14.5],
];

/** Distance from (x, z) to the nearest doorway's opening. */
export function doorwayDistance(x: number, z: number): number {
  let best = Infinity;
  for (const [ax, az, bx, bz] of HALL_DOORWAYS) {
    const vx = bx - ax;
    const vz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    best = Math.min(best, Math.hypot(x - (ax + vx * t), z - (az + vz * t)));
  }
  return best;
}
