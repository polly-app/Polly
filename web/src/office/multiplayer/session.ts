// The one multiplayer session: the socket to an office, the people in it, and the UI state.
//
// - `presence` is the React-facing store (status, code, people list, error).
// - `peers` and `clock` are read every frame by RemotePeople; they are mutated in place.
// - `sendState` is called by PresenceSender at most every 100 ms.
//
// The socket is a ServerSocket (a PartySocket that reconnects with backoff on its own, reading the
// server's `closing` codes and big frames: serverSocket.ts). Each open sends `hello`
// with the resume token from the last welcome (sessionStorage, per office), so the server gives
// back the same id and a reconnect never shows a person twice. Closes the server marks final
// (full, no such office, wrong version, replaced, removed, moved) stop the reconnecting.
//
// Owner: making an office hands back an owner key, kept in localStorage per office code and sent
// with every hello, so the maker is the owner again after a restart. The owner may remove a person
// or replace the link; on `moved` everyone present (owner or not) rejoins under the new code.

import { useSyncExternalStore } from "react";
import {
  CLOSE,
  cleanName,
  type ErrorCode,
  FINAL_CLOSES,
  type Look,
  type Peer,
  PING,
  PING_INTERVAL_MS,
  PROTOCOL_VERSION,
  type PeerState,
  parseServerMessage,
  type ServerMessage,
  type VoiceClientMessage,
  type VoiceServerMessage,
} from "../../shared/net";
import { createClock, createTrack, observe, push, serverNow, type Track } from "./interp";
import { serverUrl } from "./config";
import { ServerSocket } from "./serverSocket";
import { registerDevArea } from "../dev/areas";

export type Status = "idle" | "creating" | "connecting" | "live" | "reconnecting" | "refused";
export type Person = { id: string; name: string; avatar: string; owner: boolean };
export type PresenceState = {
  status: Status;
  /** Canonical invite code of the office, while in one. */
  code: string | null;
  selfId: string | null;
  /** I joined with the office's owner key. */
  owner: boolean;
  /** Everyone else in the office, by join order. */
  people: Person[];
  /** Plain words for the last problem, or null. */
  error: string | null;
  /** When the current reconnect started (ms), for fading peers out after a while. */
  reconnectingSince: number | null;
  /** A plain line after an owner action ("Removed Sam."), or null. */
  note: string | null;
};

export type LivePeer = { id: string; name: string; look: Look; track: Track; owner: boolean };

const NAME_KEY = "polly.mp.name";
const resumeKey = (code: string) => `polly.mp.resume.${code}`;
const ownerKeyFor = (code: string) => `polly.mp.owner.${code}`;
const clientKeyFor = (code: string) => `polly.mp.client.${code}`;

/** This browser's key for an office, made once and kept (localStorage): the room gives it back the same id. */
function clientKey(code: string): string | undefined {
  const had = read(clientKeyFor(code), () => localStorage);
  if (had) return had;
  if (typeof crypto?.getRandomValues !== "function") return undefined;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  write(clientKeyFor(code), key, () => localStorage);
  return key;
}

let state: PresenceState = { status: "idle", code: null, selfId: null, owner: false, people: [], error: null, reconnectingSince: null, note: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<PresenceState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

/** Other people, read every frame. */
export const peers = new Map<string, LivePeer>();
export const clock = createClock();

let socket: ServerSocket | null = null;
let pinger: ReturnType<typeof setInterval> | null = null;
let seq = 0;
let me: { name: string; look: Look } = { name: "", look: { avatar: "" } };

export const ERROR_TEXT: Record<ErrorCode | "unreachable" | "bad-code" | "too-many", string> = {
  full: "That office is full (16 people).",
  "no-office": "No office has that code. Check it and try again.",
  "bad-version": "Someone is on a newer Polly. Please update to join.",
  "bad-hello": "The server didn't accept the join. Try again.",
  "too-big": "The connection was closed for sending too much.",
  "too-fast": "The connection was closed for sending too fast.",
  replaced: "You joined this office from another window.",
  removed: "The office owner took you out of this office.",
  moved: "This invite link no longer works. Ask the office owner for the new one.",
  "link-limit": "That's the most new links for this hour. Try again later.",
  busy: "The office was busy and missed that. Try again.",
  unreachable: "Can't reach the Polly server right now.",
  "bad-code": "That doesn't look like an invite code.",
  "too-many": "Too many new offices from here. Wait a bit and try again.",
};

const store = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const presence = store;
export const usePresence = (): PresenceState => useSyncExternalStore(store.subscribe, store.get);

const peopleList = (): Person[] => [...peers.values()].map((p) => ({ id: p.id, name: p.name, avatar: p.look.avatar, owner: p.owner }));

function read(key: string, storage: () => Storage): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null, storage: () => Storage) {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // Storage blocked: a reload then joins as a new person, which is fine.
  }
}

export const savedName = (): string => read(NAME_KEY, () => localStorage) ?? "";

function upsert(p: Peer, serverTime: number) {
  if (p.id === state.selfId) return;
  const existing = peers.get(p.id);
  const owner = p.owner === true;
  const live: LivePeer = existing ? { ...existing, name: p.name, look: p.look, owner } : { id: p.id, name: p.name, look: p.look, track: createTrack(), owner };
  if (p.s) push(live.track, serverTime, p.s);
  peers.set(p.id, live);
}

function onMessage(msg: ServerMessage) {
  const now = performance.now();
  switch (msg.t) {
    case "welcome":
      observe(clock, msg.serverTime, now);
      peers.clear();
      set({ selfId: msg.selfId, owner: msg.owner === true });
      for (const p of msg.peers) upsert(p, msg.serverTime);
      if (state.code) write(resumeKey(state.code), msg.resume, () => sessionStorage);
      set({ status: "live", people: peopleList(), error: null, reconnectingSince: null });
      // A fresh welcome: no share until the room says otherwise (it sends `screen` right after).
      voiceListeners.forEach((l) => l({ t: "screen", holder: null }));
      return;
    case "joined":
      upsert(msg.peer, serverNow(clock, now));
      set({ people: peopleList() });
      return;
    case "left":
      peers.delete(msg.id);
      set({ people: peopleList() });
      return;
    case "batch":
      observe(clock, msg.serverTime, now);
      for (const [id, s] of msg.states) {
        if (id === state.selfId) continue;
        const p = peers.get(id);
        if (p) push(p.track, msg.serverTime, s);
      }
      return;
    case "error":
      set({ error: ERROR_TEXT[msg.code] });
      return;
    case "moved":
      moveTo(msg.code);
      return;
    case "lk-ticket":
    case "screen":
      voiceListeners.forEach((l) => l(msg));
      return;
  }
}

function stopSocket() {
  if (pinger) clearInterval(pinger);
  pinger = null;
  const s = socket;
  socket = null;
  s?.close(1000, "leave");
}

/** Joins the office with canonical code `code` as `name` with `look`. */
export function join(code: string, name: string, look: Look): void {
  const clean = cleanName(name);
  if (!clean) return;
  stopSocket();
  peers.clear();
  me = { name: clean, look };
  write(NAME_KEY, clean, () => localStorage);
  set({ status: "connecting", code, selfId: null, owner: false, people: [], error: null, reconnectingSince: null, note: null });

  const s = new ServerSocket({
    host: serverUrl(),
    party: "office",
    room: code,
    // The meeting's host sends boards and notes bigger than a frame.
    bigFrames: () => {
      const resume = read(resumeKey(code), () => sessionStorage);
      return resume ? { code, resume } : null;
    },
  });
  socket = s;
  s.addEventListener("open", () => {
    if (socket !== s) return;
    const resume = read(resumeKey(code), () => sessionStorage) ?? undefined;
    const owner = read(ownerKeyFor(code), () => localStorage) ?? undefined;
    const key = clientKey(code);
    s.send(JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, name: me.name, look: me.look, ...(resume ? { resume } : {}), ...(key ? { key } : {}), ...(owner ? { owner } : {}) }));
  });
  s.addEventListener("message", (e) => {
    if (socket !== s || e.data === "pong") return;
    const msg = parseServerMessage(e.data);
    if (msg) onMessage(msg);
    else for (const h of extraHandlers) h(e.data); // other features' messages (the meeting's)
  });
  s.addEventListener("close", (e) => {
    if (socket !== s) return;
    if (FINAL_CLOSES.has(e.code)) {
      if (e.code === CLOSE.replaced || e.code === CLOSE.removed) write(resumeKey(code), null, () => sessionStorage);
      if (e.code === CLOSE.moved) write(ownerKeyFor(code), null, () => localStorage);
      stopSocket();
      peers.clear();
      set({ status: "refused", people: [], error: state.error ?? ERROR_TEXT.unreachable, reconnectingSince: null });
      return;
    }
    if (state.status === "connecting") {
      // Never got in: say so, but keep trying in the background.
      set({ error: ERROR_TEXT.unreachable });
      return;
    }
    set({ status: "reconnecting", reconnectingSince: state.reconnectingSince ?? performance.now() });
  });
  pinger = setInterval(() => {
    if (s.readyState === WebSocket.OPEN) s.send(PING);
  }, PING_INTERVAL_MS);
}

/** Makes a new office on the server and joins it. Resolves to the code, or null (see `error`). */
export async function createOffice(name: string, look: Look): Promise<string | null> {
  if (!cleanName(name)) return null;
  set({ status: "creating", error: null });
  try {
    const res = await fetch(`${serverUrl()}/api/offices`, { method: "POST" });
    if (res.status === 429) {
      set({ status: "idle", error: ERROR_TEXT["too-many"] });
      return null;
    }
    if (!res.ok) throw new Error(String(res.status));
    const { code, ownerKey } = (await res.json()) as { code: string; ownerKey?: string };
    if (typeof ownerKey === "string") write(ownerKeyFor(code), ownerKey, () => localStorage);
    join(code, name, look);
    return code;
  } catch {
    set({ status: "idle", error: ERROR_TEXT.unreachable });
    return null;
  }
}

/** Leaves the office and goes back to the solo office. */
export function leave(): void {
  if (state.code) write(resumeKey(state.code), null, () => sessionStorage);
  stopSocket();
  peers.clear();
  set({ status: "idle", code: null, selfId: null, owner: false, people: [], error: null, reconnectingSince: null, note: null });
}

/** The office moved to a new link: the owner key comes along, and we rejoin there as we are. */
function moveTo(code: string) {
  const old = state.code;
  if (!old || code === old) return;
  const key = read(ownerKeyFor(old), () => localStorage);
  if (key) write(ownerKeyFor(code), key, () => localStorage);
  write(ownerKeyFor(old), null, () => localStorage);
  write(resumeKey(old), null, () => sessionStorage);
  const wasOwner = state.owner;
  join(code, me.name, me.look);
  set({ note: wasOwner ? "New link made. The old one no longer works." : "The owner made a new invite link. You moved along with everyone here." });
}

/** Owner only: takes a person out of the office. They can come back with the link until it's replaced. */
export function removePerson(id: string): boolean {
  const name = state.people.find((p) => p.id === id)?.name;
  if (!state.owner || !name || !sendExtra({ t: "remove", id })) return false;
  set({ note: `Took ${name} out of the office. The link still works for them until you make a new one.` });
  return true;
}

/** Owner only: replaces the invite link; everyone here moves along, the old link stops working. */
export function newLink(): boolean {
  if (!state.owner) return false;
  return sendExtra({ t: "new-link" });
}

/** Sends the player's state; the caller rate-limits. False when not connected. */
export function sendState(s: Omit<PeerState, "seq">): boolean {
  if (!socket || state.status !== "live" || socket.readyState !== WebSocket.OPEN) return false;
  seq += 1;
  socket.send(JSON.stringify({ t: "state", s: { ...s, seq } }));
  return true;
}

// Other features' messages on the office socket (the meeting's) ---------------------------------
/** Called with each server message the presence protocol does not know (raw JSON text). */
export const extraHandlers = new Set<(raw: unknown) => void>();
/** Sends a feature's message on the office socket. False when not connected. */
export function sendExtra(msg: object): boolean {
  if (!socket || state.status !== "live" || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(msg));
  return true;
}
// -------------------------------------------------------------------------------------------------

/** Dismisses the error text (and an owner note). */
export const clearError = () => set({ error: null, note: null, ...(state.status === "refused" ? { status: "idle" as Status, code: null } : {}) });

// --- voice and boardroom (spec voice-and-boardroom) ---------------------------------------------

const voiceListeners = new Set<(msg: VoiceServerMessage) => void>();

/** Voice messages from the room (`lk-ticket`, `screen`). Returns the unsubscribe. */
export function onVoiceMessage(l: (msg: VoiceServerMessage) => void): () => void {
  voiceListeners.add(l);
  return () => void voiceListeners.delete(l);
}

/** Sends a voice message to the room. False when not connected. */
export function sendVoice(msg: VoiceClientMessage): boolean {
  if (!socket || state.status !== "live" || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(msg));
  return true;
}

// The dev hook's `multiplayer` area (spec dev-mcp).
registerDevArea("multiplayer", () => ({
  status: state.status,
  code: state.code,
  selfId: state.selfId,
  owner: state.owner,
  people: state.people.map((p) => ({ id: p.id, name: p.name, owner: p.owner })),
  peers: peers.size,
  peerIds: [...peers.keys()],
  error: state.error,
  reconnecting: state.reconnectingSince !== null,
}));
