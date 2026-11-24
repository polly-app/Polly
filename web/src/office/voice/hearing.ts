// Who hears whom in the shared office, and when to be on the LiveKit call. Pure: no React,
// Three.js, DOM or LiveKit imports. Every client decides this for itself from the peer positions
// and spaces it already has from presence; LiveKit only carries the media.
//
// Two parts:
// - `hearing`: per peer, the gain, whether to subscribe to their mic (and camera), and whether
//   anyone is close enough that being on the call is worth it ("company").
// - `linkStep`: when to connect and when to drop the call (30 s with nobody around, or 30 s alone
//   in a room), as a small state machine stepped at the hearing rate (10 Hz).
//
// Rooms (`VoiceRoom`): the boardroom on level 27 and the Meeting floor's hall on level 28 (spec
// meetings). Inside one, its members hear each other at full volume; the walls keep sound in.

import { MEETING_HALL_RECT, MEETING_SPACE, sameSpace, type Space } from "../../shared/net";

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
  /** A room's rect is shrunk by this much so standing in the doorway does not count. */
  doorInset: 0.2,
  /** Drop the call after this long with nobody in range (outside the boardroom). */
  idleMs: 30_000,
  /** Drop the call after this long alone in a room. */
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

/**
 * A room where everyone inside hears everyone at full volume and nobody outside hears in: the
 * boardroom on level 27, and the Meeting floor's hall on level 28 (spec meetings). The walls are
 * soundproof both ways. `members`, when set, is who may talk in the room (the meeting's invited
 * people): anyone else in it hears nothing and is heard by nobody.
 */
export type VoiceRoom = {
  id: "boardroom" | "meeting-hall";
  building: string;
  level: number;
  rect: FloorRect;
  /** World (x, z) to the building's local (x, z): `hqWorldToLocal` from `interior/hqFrame.ts`. */
  toLocal: (x: number, z: number) => readonly [number, number];
  members?: ReadonlySet<string>;
};
/** The old single-room shape; any room still fits it. */
export type Boardroom = Omit<VoiceRoom, "id" | "members"> & Partial<Pick<VoiceRoom, "id" | "members">>;

/**
 * The Meeting floor's hall (`MEETING_HALL_RECT` in shared/net/meeting.ts, the same rect the
 * office room counts people in by; the layout checks it against the walls). Its doorways are
 * covered by the door inset as the boardroom's is.
 */
export const MEETING_HALL_ROOM = { building: "hq", level: MEETING_SPACE.level, rect: { ...MEETING_HALL_RECT } } as const;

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
  /** In the boardroom (its door sign and screen share read this). */
  inBoardroom: boolean;
  /** The room I am in and may talk in, or null (open space, or a room I am not a member of). */
  room: VoiceRoom["id"] | null;
  /** In a room I am not a member of: I hear nothing and nobody hears me. */
  shut: boolean;
  /** Someone worth being on the call for: a hearable peer within `connect`, or anyone else in my room. */
  company: boolean;
  peers: PeerHearing[];
};

/** Distance between two places on the floor plane (x, z). */
export const floorDistance = (a: Place, b: Place): number => Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2]);

/** In a room: in its building and level, and inside its rect shrunk by the door inset. */
export function inBoardroom(at: Place, room: Boardroom): boolean {
  if (at.sp.k !== "building" || at.sp.id !== room.building || at.sp.level !== room.level) return false;
  const [x, z] = room.toLocal(at.p[0], at.p[2]);
  const m = HEARING.doorInset;
  const r = room.rect;
  return x >= r.x0 + m && x <= r.x1 - m && z >= r.z0 + m && z <= r.z1 - m;
}
export const inRoom = inBoardroom;

/** The room a place is in, or null. */
export function roomOf<R extends Boardroom>(at: Place, rooms: readonly R[]): R | null {
  for (const r of rooms) if (inBoardroom(at, r)) return r;
  return null;
}

/** A member of a room: rooms without a member list take anyone. */
const memberOf = (room: Boardroom, id: string | undefined): boolean => !room.members || (id !== undefined && room.members.has(id));

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Volume at floor distance `d` in open space: 1 up to `full`, easing to 0 at `range`. */
export const gainAt = (d: number): number => (d <= HEARING.full ? 1 : d >= HEARING.range ? 0 : 1 - smoothstep(HEARING.full, HEARING.range, d));

/**
 * Who I hear and how loud. `subscribed` is the set of peer ids whose mic I am subscribed to now
 * (for the dead band). Peers in another space are never heard. Both members in the same room:
 * full volume at any distance. One in a room and one out, or in different rooms: silent, the walls
 * are soundproof. In a room I am not a member of (the meeting hall, uninvited): I hear nothing and
 * nobody hears me. `rooms` may be one room (the boardroom alone, as before) or the list.
 */
export function hearing(me: Place & { id?: string }, peers: readonly PeerPlace[], rooms: Boardroom | readonly Boardroom[], subscribed: ReadonlySet<string>): HearingResult {
  const list: readonly Boardroom[] = Array.isArray(rooms) ? rooms : [rooms as Boardroom];
  const mine = roomOf(me, list);
  const shut = !!mine && !memberOf(mine, me.id);
  let company = false;
  const out = peers.map((peer): PeerHearing => {
    const off = { id: peer.id, d: Infinity, gain: 0, subscribe: false, camera: false };
    if (!sameSpace(me.sp, peer.sp)) return off;
    const d = floorDistance(me, peer);
    const theirs = roomOf(peer, list);
    if (shut) return { ...off, d };
    if (mine || theirs) {
      if (mine !== theirs || !memberOf(theirs!, peer.id)) return { ...off, d };
      company = true;
      return { id: peer.id, d, gain: 1, subscribe: true, camera: true };
    }
    if (d <= HEARING.connect) company = true;
    const subscribe = d <= HEARING.range || (subscribed.has(peer.id) && d <= HEARING.keep);
    return { id: peer.id, d, gain: subscribe ? gainAt(d) : 0, subscribe, camera: subscribe };
  });
  const inBoard = !!mine && (mine.id === undefined || mine.id === "boardroom");
  return { inBoardroom: inBoard, room: mine && !shut ? (mine.id ?? "boardroom") : null, shut, company, peers: out };
}

// --- Connect and idle disconnect ----------------------------------------------------------------

export type LinkState = {
  /** Be on the call (the session connects or disconnects to match). */
  want: boolean;
  /** Last time there was company, or I walked into a room. */
  since: number;
  /** In a voice room (the boardroom, the meeting hall) at the last step. */
  inRoom: boolean;
  /** Already dropped for being alone on this visit to the room: wait for someone to come in. */
  aloneDropped: boolean;
};

export const LINK_START: LinkState = { want: false, since: -Infinity, inRoom: false, aloneDropped: false };

/** `inRoom`: in a room I may talk in. `company` there is anyone else in it with me (in a meeting, another present person). */
export type LinkInput = { now: number; inRoom: boolean; company: boolean };

/**
 * One step of the connect rules, the same for every room:
 * - Company (a hearable peer within `connect`, or someone else in my room with me): connect.
 * - Walking into a room connects too, so the call is ready when others arrive; alone there for
 *   `aloneMs`, drop it, and stay off until someone comes in or I leave and come back.
 * - Elsewhere, with nobody around, stay on for `idleMs` after the last company, then drop. Never
 *   connect for nobody.
 */
export function linkStep(s: LinkState, i: LinkInput): LinkState {
  const entered = i.inRoom && !s.inRoom;
  let since = s.since;
  let aloneDropped = i.inRoom ? s.aloneDropped && !entered : false;
  if (entered) since = i.now;
  if (i.company) {
    since = i.now;
    aloneDropped = false;
  }
  let want: boolean;
  if (i.company) want = true;
  else if (i.inRoom) {
    want = !aloneDropped && i.now - since < HEARING.aloneMs;
    if (!want) aloneDropped = true;
  } else want = s.want && i.now - since < HEARING.idleMs;
  return { want, since, inRoom: i.inRoom, aloneDropped };
}

// --- The meeting agent's voice (spec meeting-agent-voice) ------------------------------------------

/** The id the agent's seat takes as a peer in the hearing rules. */
export const AGENT_VOICE_ID = "agent";

/**
 * How I hear the meeting agent's voice (the host's `agent` track): as a peer sitting in the
 * agent's seat (`seat`, a world place on the Meeting floor) and a member of the hall. Present in
 * the meeting inside the hall: full volume, like any person there. Outside the hall, or in it but
 * not invited: nothing, the walls keep it in.
 */
export function agentVoiceHearing(me: Place & { id?: string }, seat: Place, rooms: readonly Boardroom[], subscribed: boolean): { subscribe: boolean; gain: number } {
  const withAgent = rooms.map((r) => (r.members ? { ...r, members: new Set([...r.members, AGENT_VOICE_ID]) } : r));
  const h = hearing(me, [{ id: AGENT_VOICE_ID, ...seat }], withAgent, subscribed ? new Set([AGENT_VOICE_ID]) : new Set());
  const p = h.peers[0];
  // The agent is heard only in its room: never across open space.
  const inside = h.room !== null && roomOf(seat, withAgent)?.id === h.room;
  return inside && p.subscribe ? { subscribe: true, gain: p.gain } : { subscribe: false, gain: 0 };
}
