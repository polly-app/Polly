// The multiplayer wire protocol, shared by the web office and the server (`server/`, on AWS).
// Pure TypeScript: no DOM, Three.js or Node APIs, so both sides compile it unchanged.
//
// JSON over one WebSocket per person. Every message has a `t` field. The client also sends the
// bare string "ping" every few seconds; the server keeps the time and answers "pong" without
// running the room. On AWS the server's closes and big frames arrive as messages (`frames.ts`).

/** Bumped on any incompatible change; a mismatch is refused with `bad-version`. */
export const PROTOCOL_VERSION = 1;

// Voice and boardroom messages live in voice.ts (spec voice-and-boardroom).
import type { VoiceClientMessage, VoiceServerMessage } from "./voice";

/** People in one office at once. The 17th is refused with `full`. */
export const MAX_PEOPLE = 16;
/** Sockets per office, joined or still saying hello. Beyond it a connect is refused. */
export const MAX_SOCKETS = 24;
/** Messages over this many bytes (UTF-16 length is a safe proxy for ASCII JSON) are dropped. */
export const MAX_MESSAGE_BYTES = 2048;
/** Display names after trimming. */
export const NAME_MAX = 24;
/** A client sends its state at most this often. */
export const SEND_INTERVAL_MS = 100;
/** The server broadcasts the changes it collected at most this often. */
export const TICK_MS = 100;
/** The client pings this often; a socket silent for `SILENT_MS` is treated as gone. */
export const PING_INTERVAL_MS = 2000;
export const SILENT_MS = 6000;
/** A socket must say hello within this long. */
export const HELLO_TIMEOUT_MS = 5000;

export const PING = "ping";
export const PONG = "pong";

/** Where a person is: outside on the island, or on a level of a building ("hq" or a tower id). */
export type Space = { k: "island" } | { k: "building"; id: string; level: number };

/** The body clip a peer plays. Jumps are shown with `air` on top of whichever clip plays. */
export const PEER_ANIMS = ["idle", "walk", "run", "sit", "wave", "talk"] as const;
export type PeerAnim = (typeof PEER_ANIMS)[number];

/** One person's moment-to-moment state. */
export type PeerState = {
  /** World position in metres, rounded to 1 cm. */
  p: [number, number, number];
  /** Facing, radians in [-PI, PI], rounded to 0.01. */
  yaw: number;
  anim: PeerAnim;
  /** Ground speed, m/s (walk and run play at the matching rate). */
  spd: number;
  /** 0 on the ground, up to 1 in the air (the jump tuck). */
  air: number;
  sp: Space;
  /**
   * The person's scooter, when they have one out: [x, y, z, yaw, pitch, lean, steer, stand,
   * fall, brake]. `fall` is signed by the side it lies on (+ its left). Optional: older clients
   * leave it out.
   */
  sc?: number[];
  /** On the scooter: [kind (1 getting on, 2 riding, 3 getting off), progress 0..1, side ±1]. */
  rd?: number[];
  /** The client's counter; older states are ignored. */
  seq: number;
};

/** How a person looks: an avatar id from the character catalog. Never a URL. */
export type Look = { avatar: string };

/** `owner`: joined with the office's owner key (the person who made it). */
export type Peer = { id: string; name: string; look: Look; s: PeerState | null; owner?: true };

export type ErrorCode =
  | "full"
  | "no-office"
  | "bad-version"
  | "bad-hello"
  | "too-big"
  | "too-fast"
  | "replaced"
  // office-owner: the owner removed this person; this link was replaced; too many new links.
  | "removed"
  | "moved"
  | "link-limit"
  // aws-move: the office stayed busy with other changes and dropped this one (send it again).
  | "busy";

// --- office owner ---------------------------------------------------------------------------------
// `POST /api/offices` answers an owner key next to the code. The room keeps only its SHA-256. A hello
// carrying the key joins as the owner: tagged `owner` for everyone, and alone allowed to remove a
// person (`remove`) or replace the invite link (`new-link`). A new link makes a fresh office with
// the same owner key, sends everyone present `moved { code }` and closes the old office for good, so
// whoever holds the old link (and isn't here) can't get in again.

/** The owner key: 32 lower-case hex characters (16 random bytes). */
export const OWNER_KEY = /^[0-9a-f]{32}$/;
/** New links one office (and the offices it moved to) may make per hour. */
export const NEW_LINKS_PER_HOUR = 5;

// --- client -> server ----------------------------------------------------------------------------
/** `key`: this browser's own key for the office (localStorage), so coming back after a reload or a closed tab gets the same id. */
export type HelloMsg = { t: "hello"; v: number; name: string; look: Look; resume?: string; key?: string; owner?: string };
export type StateMsg = { t: "state"; s: PeerState };
/** Owner only: take a person out of the office. */
export type RemoveMsg = { t: "remove"; id: string };
/** Owner only: replace the invite link (everyone here moves along). */
export type NewLinkMsg = { t: "new-link" };
export type ClientMessage = HelloMsg | StateMsg | RemoveMsg | NewLinkMsg | VoiceClientMessage;

// --- server -> client ----------------------------------------------------------------------------
export type WelcomeMsg = { t: "welcome"; selfId: string; resume: string; peers: Peer[]; serverTime: number; owner?: true };
export type JoinedMsg = { t: "joined"; peer: Peer };
export type LeftMsg = { t: "left"; id: string };
export type BatchMsg = { t: "batch"; serverTime: number; states: [string, PeerState][] };
export type ErrorMsg = { t: "error"; code: ErrorCode };
/** The office got a new invite code; everyone present rejoins there (the old one is closed). */
export type MovedMsg = { t: "moved"; code: string };
export type ServerMessage = WelcomeMsg | JoinedMsg | LeftMsg | BatchMsg | ErrorMsg | MovedMsg | VoiceServerMessage;

/** WebSocket close codes the server uses (4000-4999 is the application range). */
export const CLOSE = {
  replaced: 4000,
  helloTimeout: 4001,
  badVersion: 4002,
  full: 4003,
  noOffice: 4004,
  tooBig: 4005,
  tooFast: 4006,
  badHello: 4007,
  silent: 4008,
  removed: 4009,
  moved: 4011,
} as const;

/** Codes after which the client must not reconnect on its own. */
export const FINAL_CLOSES: ReadonlySet<number> = new Set([
  CLOSE.replaced,
  CLOSE.badVersion,
  CLOSE.full,
  CLOSE.noOffice,
  CLOSE.removed,
  CLOSE.moved,
]);

export const ISLAND: Space = { k: "island" };

export function sameSpace(a: Space, b: Space): boolean {
  if (a.k === "island" || b.k === "island") return a.k === b.k;
  return a.id === b.id && a.level === b.level;
}

/** A stable string for a space ("island", "hq:3"), for keys and maps. */
export const spaceKey = (s: Space): string => (s.k === "island" ? "island" : `${s.id}:${s.level}`);
