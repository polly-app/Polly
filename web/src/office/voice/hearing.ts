// Who hears whom in the shared office, and when to be on the LiveKit call. Pure: no React,
// Three.js, DOM or LiveKit imports. Every client decides this for itself from the peer positions
// and spaces it already has from presence; LiveKit only carries the media.
//
// Two parts:
// - `hearing`: per peer, the gain, whether to subscribe to their mic (and camera), and whether
//   anyone is close enough that being on the call is worth it ("company").
// - `linkStep`: when to connect and when to drop the call (30 s with nobody around, or 30 s alone
//   in the boardroom), as a small state machine stepped at the hearing rate (10 Hz).

import { sameSpace, type Space } from "../../shared/net";

export type { Space };

/** An axis-aligned rectangle on the floor plane, in building-local metres. */
export type FloorRect = { x0: number; z0: number; x1: number; z1: number };

/** Distances in metres (floor plane) and times in milliseconds. */
export const HEARING = {
  /** Full volume up to here. */
  full: 2,
  /** Subscribe at or under this distance; the gain reaches 0 here. */
  range: 8,
  /** Once subscribed, keep the subscription until past this distance (the dead band). */
  keep: 9,
  /** A hearable peer this close counts as company: connect early so the join delay is hidden. */
  connect: 10,
  /** The boardroom rect is shrunk by this much so standing in the doorway does not count. */
  doorInset: 0.2,
  /** Drop the call after this long with nobody in range (outside the boardroom). */
  idleMs: 30_000,
  /** Drop the call after this long alone in the boardroom. */
  aloneMs: 30_000,
} as const;

/**
 * The boardroom: the CEO office's glass meeting room on the HQ's top floor (level 27). The rect is
 * its zone in `interior/specialLayout.ts` (HQ-local, +z toward the plaza): the glass walls are at
 * x 5.0 (with the 1.65 m doorway at z 1.95 to 3.6), z -1.8 and z 3.6, and the facade at x 9.9.
 * The display hangs on the room's north wall (the deep green feature wall), facing +z into the
 * room; `display` is the pose of a 16:9-ish plane just in front of its face (yaw 0 faces +z).
 * A test checks both against the layout.
 */
export const BOARDROOM = {
  building: "hq",
  level: 27,
  rect: { x0: 5.06, z0: -1.74, x1: 9.9, z1: 3.54 },
  display: { x: 7.45, y: 1.36, z: -1.66, yaw: 0, width: 1.9, height: 1.08 },
} as const;

export type Boardroom = {
  building: string;
  level: number;
  rect: FloorRect;
  /** World (x, z) to the building's local (x, z): `hqWorldToLocal` from `interior/hqFrame.ts`. */
  toLocal: (x: number, z: number) => readonly [number, number];
};

/** A person's place: world position (metres) and space, as presence sends them. */
export type Place = { p: readonly [number, number, number]; sp: Space };
export type PeerPlace = Place & { id: string };

export type PeerHearing = {
  id: string;
  /** Distance on the floor plane, metres; Infinity when not in my space. */
  d: number;
  /** Target volume, 0 to 1 (ease toward it in the session to avoid clicks). */
  gain: number;
  /** Subscribe to their mic. */
  subscribe: boolean;
  /** Their camera bubble may show (the session still caps it to the nearest few). */
  camera: boolean;
};

export type HearingResult = {
  inBoardroom: boolean;
  /** Someone worth being on the call for: a hearable peer within `connect`, or, in the boardroom, anyone else in it. */
  company: boolean;
  peers: PeerHearing[];
};

/** Distance between two places on the floor plane (x, z). */
export const floorDistance = (a: Place, b: Place): number => Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2]);

/** In the boardroom: in its building and level, and inside its rect shrunk by the door inset. */
export function inBoardroom(at: Place, room: Boardroom): boolean {
  if (at.sp.k !== "building" || at.sp.id !== room.building || at.sp.level !== room.level) return false;
  const [x, z] = room.toLocal(at.p[0], at.p[2]);
  const m = HEARING.doorInset;
  const r = room.rect;
  return x >= r.x0 + m && x <= r.x1 - m && z >= r.z0 + m && z <= r.z1 - m;
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Volume at floor distance `d` in open space: 1 up to `full`, easing to 0 at `range`. */
export const gainAt = (d: number): number => (d <= HEARING.full ? 1 : d >= HEARING.range ? 0 : 1 - smoothstep(HEARING.full, HEARING.range, d));

/**
 * Who I hear and how loud. `subscribed` is the set of peer ids whose mic I am subscribed to now
 * (for the dead band). Peers in another space are never heard. Both in the boardroom: full volume
 * at any distance. Exactly one of us in it: silent, the walls are soundproof.
 */
export function hearing(me: Place, peers: readonly PeerPlace[], room: Boardroom, subscribed: ReadonlySet<string>): HearingResult {
  const meIn = inBoardroom(me, room);
  let company = false;
  const out = peers.map((peer): PeerHearing => {
    if (!sameSpace(me.sp, peer.sp)) return { id: peer.id, d: Infinity, gain: 0, subscribe: false, camera: false };
    const d = floorDistance(me, peer);
    const peerIn = inBoardroom(peer, room);
    if (meIn && peerIn) {
      company = true;
      return { id: peer.id, d, gain: 1, subscribe: true, camera: true };
    }
    if (meIn || peerIn) return { id: peer.id, d, gain: 0, subscribe: false, camera: false };
    if (d <= HEARING.connect) company = true;
    const subscribe = d <= HEARING.range || (subscribed.has(peer.id) && d <= HEARING.keep);
    return { id: peer.id, d, gain: subscribe ? gainAt(d) : 0, subscribe, camera: subscribe };
  });
  return { inBoardroom: meIn, company, peers: out };
}

// --- Connect and idle disconnect ----------------------------------------------------------------

export type LinkState = {
  /** Be on the call (the session connects or disconnects to match). */
  want: boolean;
  /** Last time there was company, or I walked into the boardroom. */
  since: number;
  /** In the boardroom at the last step. */
  inBoardroom: boolean;
  /** Already dropped for being alone on this boardroom visit: wait for someone to come in. */
  aloneDropped: boolean;
};

export const LINK_START: LinkState = { want: false, since: -Infinity, inBoardroom: false, aloneDropped: false };

export type LinkInput = { now: number; inBoardroom: boolean; company: boolean };

/**
 * One step of the connect rules:
 * - Company (a hearable peer within `connect`, or someone else in the boardroom with me): connect.
 * - Walking into the boardroom connects too, so the call is ready when others arrive; alone there
 *   for `aloneMs`, drop it, and stay off until someone comes in or I leave and come back.
 * - Elsewhere, with nobody around, stay on for `idleMs` after the last company, then drop. Never
 *   connect for nobody.
 */
export function linkStep(s: LinkState, i: LinkInput): LinkState {
  const entered = i.inBoardroom && !s.inBoardroom;
  let since = s.since;
  let aloneDropped = i.inBoardroom ? s.aloneDropped && !entered : false;
  if (entered) since = i.now;
  if (i.company) {
    since = i.now;
    aloneDropped = false;
  }
  let want: boolean;
  if (i.company) want = true;
  else if (i.inBoardroom) {
    want = !aloneDropped && i.now - since < HEARING.aloneMs;
    if (!want) aloneDropped = true;
  } else want = s.want && i.now - since < HEARING.idleMs;
  return { want, since, inBoardroom: i.inBoardroom, aloneDropped };
}
