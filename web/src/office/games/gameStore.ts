// The Game Room as this page sees it (spec game-room-play, part B): every station's view, the day's
// board, the drawing so far, my phone pad code, and what the HUD shows (the station I stand at, the
// leave confirm, a callout). Room frames come in through the office socket's `extraHandlers`; in a
// solo office a host in the page (localHost.ts) answers chess the same way, so the games never ask
// which one they talk to.
//
// High-rate things stay out of the store: live aims (`aimOf`, `onAim`) and game events
// (`onGameEvent`) go to listeners, so a dart's flight or a roll never re-renders the HUD.

import { useSyncExternalStore } from "react";
import {
  type GameBoard,
  type GameClientMessage,
  type GameEvent,
  type GameServerMessage,
  parseGameServerMessage,
  type Station,
  type StationView,
  STATIONS,
  type Stroke,
} from "../../shared/net";
import { seatOwner } from "../../shared/net/games/types";
import { undoStrokes } from "../../shared/net/games/draw/rules";
import { extraHandlers, presence, savedName, sendExtra } from "../multiplayer/session";
import { LocalHost } from "./localHost";
import { PadRelayLink, relayUsedBefore } from "./padRelay";
import { DRAW_CORNER_RECT } from "../../shared/net/games/draw/corner";
import { onGameFloorNow } from "./stations";
import { registerDevArea } from "../dev/areas";

export type Callout = { text: string; at: number; id: number };

export type GameState = {
  views: Partial<Record<Station, StationView>>;
  board: GameBoard | null;
  /** The drawing so far this round (draw & guess). */
  strokes: Stroke[];
  /** Bumped on every change to `strokes`, so painters can tell. */
  strokesVersion: number;
  /** My last phone pad code, and when it runs out. */
  pad: { code: string; exp: number } | null;
  /** The station whose prompt circle I stand in (level 26 only). */
  near: Exclude<Station, "draw"> | null;
  /** I stand in the drawing corner. */
  inCorner: boolean;
  /** "Leave the game?" is up. */
  confirmLeave: boolean;
  /** Finished games I closed: hidden until that station starts something new. */
  closed: Station[];
  callout: Callout | null;
};

export const GAME_START: GameState = { views: {}, board: null, strokes: [], strokesVersion: 0, pad: null, near: null, inCorner: false, confirmLeave: false, closed: [], callout: null };

let state = GAME_START;
const listeners = new Set<() => void>();

export const gameStore = {
  get: (): GameState => state,
  set(patch: Partial<GameState>) {
    let changed = false;
    for (const k of Object.keys(patch) as (keyof GameState)[]) if (!Object.is(state[k], patch[k])) changed = true;
    if (!changed) return;
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Back to nothing (a new office socket, tests). */
  reset() {
    state = GAME_START;
    aims.clear();
    listeners.forEach((l) => l());
  },
};

export const useGames = (): GameState => useSyncExternalStore(gameStore.subscribe, gameStore.get);
export const useStation = (st: Station): StationView | null => useSyncExternalStore(gameStore.subscribe, () => gameStore.get().views[st] ?? null);
export const useBoard = (): GameBoard | null => useSyncExternalStore(gameStore.subscribe, () => gameStore.get().board);

// --- who I am, and where messages go ------------------------------------------------------------

/** In a shared office (the socket is live): the room hosts every game. Alone: the page hosts chess. */
export const shared = (): boolean => presence.get().status === "live";

/** My person id: my presence id in a shared office, "me" alone. */
export const me = (): string => (shared() ? (presence.get().selfId ?? "me") : "me");

/** My name as seats carry it. */
export const myName = (): string => savedName() || "You";

let local: LocalHost | null = null;
const host = (): LocalHost => {
  if (local) return local;
  local = new LocalHost((msg) => receive(msg), () => ({ id: "me", name: myName() }));
  local.sink = { view: (v) => relay?.sendView(v), event: (st, ev) => relay?.sendEvent(st, ev) };
  return local;
};

// The solo pad relay: made on the first "Use your phone" (or a join after a phone was used here).
let relay: PadRelayLink | null = null;
const padRelay = (): PadRelayLink =>
  (relay ??= new PadRelayLink({
    name: myName,
    onCode: (code, exp) => receive({ t: "g-pad-code", code, exp }),
    onPads: (n) => local?.setPad(n > 0),
    onInput: (m) => host().padInput(m),
    view: () => host().padViewNow(),
  }));

/** Sends a game message to the room, or to the page's own host when alone. False if it went nowhere. */
export function sendGame(msg: GameClientMessage): boolean {
  if (shared()) return sendExtra(msg);
  // Alone, a phone pad pairs through the relay.
  if (msg.t === "g-pad-code") {
    padRelay().requestCode();
    return true;
  }
  // As in the room: joining needs you on the Game Room floor.
  if (msg.t === "g-join" && !onGameFloorNow()) return false;
  // A phone used here before can come back as soon as I join a game it plays.
  if (msg.t === "g-join" && (msg.st === "darts" || msg.st === "bowling") && relayUsedBefore()) padRelay().start();
  // Draw & guess has no join (the corner is its lobby): its start brings the phone back.
  if (msg.t === "g-start" && msg.st === "draw" && relayUsedBefore()) padRelay().start();
  return host().handle(msg);
}

/** Who sits at a seat, as a person id (an agent seat: its owner). */
export const ownerOf = seatOwner;

/** My seat index in a view, or -1 (an agent seat of mine does not count). */
export const mySeat = (v: StationView | null | undefined, id: string = me()): number => (v ? v.seats.findIndex((s) => s.kind === "person" && s.id === id) : -1);

/**
 * The station I am in now: playing first, then a lobby, then a finished game I have not closed.
 * Draw & guess counts when I am in its seats.
 */
export function myStation(s: GameState = state, id: string = me()): Station | null {
  for (const phase of ["playing", "lobby", "over"] as const) {
    for (const st of STATIONS) {
      const v = s.views[st];
      if (!v || v.phase !== phase || mySeat(v, id) < 0) continue;
      if (phase === "over" && s.closed.includes(st)) continue;
      return st;
    }
  }
  return null;
}

export const useMyStation = (): Station | null => useSyncExternalStore(gameStore.subscribe, () => myStation());

// --- room frames -------------------------------------------------------------------------------

type EventListener = (ev: GameEvent) => void;
const eventListeners = new Map<Station, Set<EventListener>>();

/** A game's events (a move, a dart, a roll, a guess). Returns the unsubscribe. */
export function onGameEvent(st: Station, cb: EventListener): () => void {
  let set = eventListeners.get(st);
  if (!set) eventListeners.set(st, (set = new Set()));
  set.add(cb);
  return () => void set!.delete(cb);
}

const aims = new Map<string, { v: [number, number]; at: number }>();
const aimListeners = new Set<(st: Station, who: string, v: [number, number]) => void>();

/** Someone's live aim cross (darts) or stand (bowling), and when it came. */
export const aimOf = (st: Station, who: string): { v: [number, number]; at: number } | null => aims.get(`${st}:${who}`) ?? null;

/** Live aims as they come. Returns the unsubscribe. */
export function onAim(cb: (st: Station, who: string, v: [number, number]) => void): () => void {
  aimListeners.add(cb);
  return () => void aimListeners.delete(cb);
}

/** Applies one room frame (the room's, or the page host's). Exported for the local host and tests. */
export function receive(msg: GameServerMessage): void {
  switch (msg.t) {
    case "g-view": {
      const v = msg.v;
      const was = state.views[v.st];
      const patch: Partial<GameState> = { views: { ...state.views, [v.st]: v } };
      // A finished game I closed stays closed until the station moves on from it.
      if (state.closed.includes(v.st) && v.phase !== "over") patch.closed = state.closed.filter((x) => x !== v.st);
      // A new draw & guess game starts on a clean sheet.
      if (v.st === "draw" && v.phase === "playing" && was?.phase !== "playing") Object.assign(patch, { strokes: [], strokesVersion: state.strokesVersion + 1 });
      gameStore.set(patch);
      return;
    }
    case "g-event": {
      if (msg.st === "draw") {
        const ev = msg.ev as { k: string; s?: Stroke[] };
        if (ev.k === "strokes" && ev.s) gameStore.set({ strokes: [...state.strokes, ...ev.s], strokesVersion: state.strokesVersion + 1 });
        else if (ev.k === "clear") gameStore.set({ strokes: [], strokesVersion: state.strokesVersion + 1 });
        else if (ev.k === "undo") gameStore.set({ strokes: undoStrokes(state.strokes), strokesVersion: state.strokesVersion + 1 });
      }
      eventListeners.get(msg.st)?.forEach((l) => l(msg.ev));
      return;
    }
    case "g-strokes-all":
      gameStore.set({ strokes: msg.strokes, strokesVersion: state.strokesVersion + 1 });
      return;
    case "g-aim":
      aims.set(`${msg.st}:${msg.who}`, { v: msg.v, at: performance.now() });
      aimListeners.forEach((l) => l(msg.st, msg.who, msg.v));
      return;
    case "g-board":
      gameStore.set({ board: msg.b });
      return;
    case "g-pad-code":
      gameStore.set({ pad: { code: msg.code, exp: msg.exp } });
      return;
  }
}

// --- the HUD's small things --------------------------------------------------------------------

let calloutId = 0;
/** A short word in the HUD ("Strike", "Check"), quiet and brief. */
export function showCallout(text: string): void {
  gameStore.set({ callout: { text, at: performance.now(), id: ++calloutId } });
}

/** Hides a finished game of mine (Leave on its end card). */
export function closeGame(st: Station): void {
  if (!state.closed.includes(st)) gameStore.set({ closed: [...state.closed, st], confirmLeave: false });
}

/**
 * Out of draw & guess: the corner is its lobby (people play by standing in it), so leaving it is
 * stepping out of it, just past its open side, the way I was facing.
 */
export function exitDrawCorner(): void {
  // Loaded when used: the world's modules stay out of this store (and its tests).
  void Promise.all([import("../explore/Explorer"), import("../interior/hqFrame")]).then(([{ playerControl, playerPose }, { localToWorld, worldToLocal }]) => {
    const [, z] = worldToLocal(playerPose.x, playerPose.z);
    const r = DRAW_CORNER_RECT;
    const [x, wz] = localToWorld(r.x1 + 1.0, Math.min(r.z1 - 0.8, Math.max(r.z0 + 0.8, z)));
    playerControl.place = { x, z: wz, yaw: playerPose.yaw };
  });
}

/** Leaves the station I am in: a lobby at once, a running game through the room (the confirm comes first). */
export function leaveStation(st: Station): void {
  const v = state.views[st];
  gameStore.set({ confirmLeave: false });
  if (!v) return;
  if (v.phase === "over") return closeGame(st);
  sendGame({ t: "g-leave", st });
}

// --- wiring ------------------------------------------------------------------------------------

let wired = false;

/** Listens to the room. Safe to call more than once. */
export function wireGames(): void {
  if (wired) return;
  wired = true;
  extraHandlers.add((raw) => {
    const msg = parseGameServerMessage(raw);
    if (msg) receive(msg);
  });
  // A new socket (a first join, a reconnect, leaving for the solo office) starts from nothing: the
  // room sends every station right after its welcome; alone, the page host's games carry on.
  let was = presence.get().status;
  presence.subscribe(() => {
    const now = presence.get().status;
    if (now !== was && (now === "live" || now === "idle" || now === "refused")) {
      // Shared: the office room pairs pads, so the solo relay goes (before the reset, so the page
      // host's "no pad" views land in the store being cleared).
      if (now === "live" && relay) {
        relay.stop();
        relay = null;
      }
      gameStore.reset();
      if (now !== "live") local?.replay();
    }
    was = now;
  });
  // Alone, the page host runs draw & guess: it needs to know when I am in the drawing corner.
  let corner = false;
  gameStore.subscribe(() => {
    const c = gameStore.get().inCorner;
    if (c === corner) return;
    corner = c;
    if (!shared()) host().setCorner(c);
  });
}

// The dev hook's `games` area (spec dev-mcp): each station's phase and seats, and where I am.
registerDevArea("games", () => ({
  stations: Object.fromEntries(Object.entries(state.views).map(([st, v]) => [st, v ? { phase: v.phase, seats: v.seats, notice: v.notice } : null])),
  mine: myStation(),
  near: state.near,
  inCorner: state.inCorner,
  confirmLeave: state.confirmLeave,
  board: state.board !== null,
  shared: shared(),
  callout: state.callout?.text ?? null,
}));
