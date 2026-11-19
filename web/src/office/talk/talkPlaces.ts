// Where the user and an agent sit to talk, in HQ-local metres (see interior/types.ts for the
// frame). Pure: no React, Three.js or DOM imports.
//
//  - On an office floor: the talk nook beside the agent's desk pod (two armchairs face to face
//    across a low table, see `talkNook` in interior/layout.ts).
//  - On the top floor, with the Chief of Staff: the two armchairs of the sitting group on the walk
//    from the lift to the CEO's desk.
//  - At the CEO's desk: the user in the executive chair, the agent in the guest chair across the
//    desk, walked in from the lift.
//
// The numbers of the top floor follow `ceoFurniture()` in interior/specialLayout.ts.

import { liftFrame } from "../interior/liftFrame";
import { CEO_LEVEL } from "../interior/specialFloors";
import type { Desk, FloorLayout, Spot } from "../interior/types";

type Point = [number, number];

/**
 * A seat for the user: where the body sits (`x`, `z`, facing `yaw`, seat `seatY` above the floor),
 * where it stands once up (`stand`, just in front of the seat, clear of it), and the walkable point
 * it then steps to before the user has the body back (`out`).
 */
export type UserSeat = { x: number; z: number; yaw: number; seatY: number; stand: Point; out: Point };

export type TalkSeats = { user: UserSeat; agent: Spot };

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** How far in front of an armchair's seat a person stands before sitting back into it. */
const FRONT = 0.42;

/** A user seat on an armchair spot: up in front of it, then out to its approach point. */
export function userSeatOf(spot: Spot): UserSeat {
  const f: Point = [Math.sin(spot.yaw), Math.cos(spot.yaw)];
  return {
    x: spot.x,
    z: spot.z,
    yaw: spot.yaw,
    seatY: spot.seatY ?? 0.44,
    stand: [spot.x + f[0] * FRONT, spot.z + f[1] * FRONT],
    out: [spot.approach[0], spot.approach[1]],
  };
}

/**
 * The talk nook nearest the agent's desk, the user in the seat nearer to where the user stands
 * now (`from`) and the agent across. Null on a floor without nooks.
 */
export function nookSeats(layout: FloorLayout, desk: Pick<Desk, "seat"> | null, from: Point): TalkSeats | null {
  const nooks = layout.nooks ?? [];
  if (nooks.length === 0) return null;
  const centre = (n: (typeof nooks)[number]): Point => [(n.seats[0].x + n.seats[1].x) / 2, (n.seats[0].z + n.seats[1].z) / 2];
  const anchor = desk ? desk.seat : from;
  const nook = nooks.reduce((a, b) => (dist(centre(b), anchor) < dist(centre(a), anchor) ? b : a));
  const [a, b] = nook.seats;
  const userFirst = dist([a.x, a.z], from) <= dist([b.x, b.z], from);
  const [u, g] = userFirst ? [a, b] : [b, a];
  return { user: userSeatOf(u), agent: g };
}

// --- The top floor ------------------------------------------------------------------------------

const Q = Math.PI / 2;

/** The sitting group's armchairs (at x -1.35 and 1.35, z 1.4), face to face across the table. */
export const CEO_LOUNGE: readonly [Spot, Spot] = [
  { x: -1.27, z: 1.4, yaw: Q, pose: "sit", cell: "common", seatY: 0.44, approach: [-1.35, 2.4] },
  { x: 1.27, z: 1.4, yaw: -Q, pose: "sit", cell: "common", seatY: 0.44, approach: [1.35, 2.4] },
];

/** The user and the Chief in the sitting group: the user in the armchair nearer to them. */
export function loungeSeats(from: Point): TalkSeats {
  const [a, b] = CEO_LOUNGE;
  const userFirst = dist([a.x, a.z], from) <= dist([b.x, b.z], from);
  const [u, g] = userFirst ? [a, b] : [b, a];
  // Up toward the lift side of the rug: clear of the armchair and the coffee table.
  return { user: { ...userSeatOf(u), stand: [u.approach[0], u.approach[1] - 0.25], out: u.approach }, agent: g };
}

/**
 * The executive chair: the user faces -z, the room and the lift, the window behind. Getting up,
 * the body rises behind the desk and steps out past its east end.
 */
export const CEO_CHAIR: UserSeat = { x: 0, z: 7.11, yaw: Math.PI, seatY: 0.49, stand: [0, 7.3], out: [1.85, 7.3] };

/**
 * The guest chair on the east side of the desk (at x 0.78, z 4.5, turned 0.2 rad toward the
 * middle): a visitor walks up beside it (`stand`), then sits, facing the user.
 */
export const CEO_GUEST: Spot & { stand: Point } = {
  x: 0.77,
  z: 4.55,
  yaw: -0.2,
  pose: "sit",
  cell: "executive",
  seatY: 0.47,
  approach: [1.65, 3.9],
  stand: [1.5, 4.55],
};

/** Inside the lift cabin of the top floor: where a visitor appears and where it goes to leave. */
export function ceoLiftSpots(): { arrive: Point; leave: Point } {
  const c = liftFrame(CEO_LEVEL).cabin;
  const x = (c.x0 + c.x1) / 2;
  return { arrive: [x, c.z1 - 0.7], leave: [x, (c.z0 + c.z1) / 2 - 0.2] };
}

/** How near (metres, HQ-local) the user must stand to an agent for E to talk with them. */
export const TALK_REACH = 2.1;
/** The executive desk's footprint (its top and the chair behind it), and how near its edge E sits the user down. */
export const CEO_DESK_RECT = { x0: -1.48, z0: 5.56, x1: 1.48, z1: 7.84 } as const;
export const DESK_REACH = 1.25;

/** True when the user stands within reach of the executive desk. */
export function nearCeoDesk(x: number, z: number): boolean {
  const r = CEO_DESK_RECT;
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.hypot(dx, dz) < DESK_REACH;
}

/**
 * Of the agents around the user, the one E talks to: within reach, the one the user faces most,
 * nearer breaking ties. `yaw` is the user's facing (HQ-local). Null when nobody is in reach.
 */
export function pickNear(
  user: { x: number; z: number; yaw: number },
  agents: readonly { id: string; x: number; z: number }[],
  reach = TALK_REACH,
): string | null {
  let best: string | null = null;
  let score = -Infinity;
  const fx = Math.sin(user.yaw);
  const fz = Math.cos(user.yaw);
  for (const a of agents) {
    const dx = a.x - user.x;
    const dz = a.z - user.z;
    const d = Math.hypot(dx, dz);
    if (d > reach) continue;
    // Facing them counts most; right behind the user still counts when close.
    const facing = d < 1e-6 ? 1 : (dx * fx + dz * fz) / d;
    const s = facing - d / reach;
    if (s > score) {
      score = s;
      best = a.id;
    }
  }
  return best;
}
