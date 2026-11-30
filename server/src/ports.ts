// The ports the server runs on: what a room, the HTTP routes and the socket events need from a
// platform. `aws/` implements them on DynamoDB, API Gateway, SQS and S3; `local/` in memory, on
// `ws` and timers, for `pnpm dev` and the tests. Nothing outside those two folders knows which.
//
// A room (one office or one solo pad relay) is stored as one partition:
//
// | sk            | Holds                                                                     |
// | ROOM          | `version` (every room-wide change bumps it), the alarm and the game wake  |
// | CONN#<connId> | one socket: its state fields, last ping, rate limiter, pending messages   |
// | K#<key>       | the room's key-value storage (`ctx.storage` in the rooms)                 |
//
// Room-wide changes are written with a version check and retried on conflict (`commit`); a
// socket's own fields (its movement, ping, limiter) are written without one, field by field, so
// they never conflict and never undo another writer's fields.

import type { Limiter } from "./limits";

export type RoomKind = "office" | "relay";

/** The partition of a room. */
export const roomPk = (kind: RoomKind, name: string) => `${kind === "office" ? "OFFICE" : "RELAY"}#${name}`;

/** One socket as stored. `state` is what the room keeps on it (`conn.setState`). */
export type ConnRecord = {
  id: string;
  state: Record<string, unknown> | null;
  /** Last `ping` (ms), 0 when none yet. */
  pinged: number;
  lim: Limiter | null;
  /** Messages for a socket that could not take them yet (refused while it connected). */
  pending: Outgoing[] | null;
};

export type RoomMeta = {
  version: number;
  /** When the room's alarm is due (ms), or null. */
  alarm: number | null;
  /** When the earliest game deadline is due (ms), or null. */
  gameAt: number | null;
};

/** A value stored under a key, or a pointer to a blob for a big one (resolved by the store). */
export type Loaded = { meta: RoomMeta; conns: ConnRecord[]; kv: Map<string, unknown> };

export const DELETED = Symbol("deleted");

export type ConnOp =
  | { put: Omit<ConnRecord, "id"> }
  | { del: true }
  | { set: Record<string, unknown>; unset: string[]; pinged?: number; lim?: Limiter; pending?: Outgoing[] | null };

export type Commit = {
  /** The version read, for a room-wide change; null for a socket's own fields only. */
  version: number | null;
  meta?: { alarm?: number | null; gameAt?: number | null };
  conns: Map<string, ConnOp>;
  kv: Map<string, unknown | typeof DELETED>;
  /** Only with `version: null`: write `s` only when its `seq` is newer than the stored one. */
  seq?: number;
};

export type CommitResult = "ok" | "conflict" | "gone";

/** A message for a socket: text, or a close (sent as `closing` first, then the socket is dropped). */
export type Outgoing = { data: string } | { close: number; reason: string };

export interface Store {
  /** Everything of a room: meta, sockets and storage. A room never made reads as version 0. */
  load(pk: string): Promise<Loaded>;
  /** Writes a commit. "conflict": the version moved on; "gone": the socket of a fields-only commit is gone. */
  commit(pk: string, c: Commit): Promise<CommitResult>;
  /** True while the room is still at `version` (a run that only answers checks it before sending). */
  check(pk: string, version: number): Promise<boolean>;

  // Plain items outside rooms.
  get<T>(pk: string, sk: string): Promise<T | null>;
  put(pk: string, sk: string, value: object, ttlSec?: number): Promise<void>;
  delete(pk: string, sk: string): Promise<void>;
  /** Adds `by` to a counter and answers the new value. */
  add(pk: string, sk: string, by: number, ttlSec?: number): Promise<number>;
}

export interface Sender {
  /** "gone" when the socket no longer exists. */
  send(connId: string, data: string): Promise<"ok" | "gone">;
  /** Sends `{ t: "closing", code }`, then drops the socket. */
  close(connId: string, code: number, reason: string): Promise<void>;
}

export type WakeKind = "alarm" | "game";
export type Wake = { kind: RoomKind; name: string; what: WakeKind; at: number };

export interface Waker {
  /** Runs `onWake(w)` at `w.at` (or soon after). Duplicates and stale wakes are harmless. */
  at(w: Wake): Promise<void>;
}

export interface Blobs {
  put(key: string, body: string): Promise<void>;
  get(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
  /** A URL a page may PUT exactly `size` bytes to, for a few minutes. */
  signPut(key: string, size: number): Promise<string>;
  /** Where a page reads `key` (the public site's `/frames/...`). */
  publicUrl(key: string): string;
}

export type LiveKitKeys = { url: string; key: string; secret: string };

/** What a platform hands the server. */
export type Ports = {
  store: Store;
  sender: Sender;
  waker: Waker;
  blobs: Blobs;
  /** The site's own address (`PUBLIC_ORIGIN`): links, and the Origin a browser guest sends. */
  publicOrigin: string;
  liveKit(): Promise<LiveKitKeys | null>;
  log(line: string): void;
};

/** Frames bigger than this go through S3 (API Gateway's frame limit). */
export const FRAME_MAX = 32 * 1024;
