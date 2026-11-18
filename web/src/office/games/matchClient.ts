// This client's link to a match (its GameRoom): as a player when the office gave it a seat, as a
// spectator when a match runs on the floor it is on. Holds the React-facing match view (score,
// server, ping, phone, end screen) and the per-frame netcode state (prediction, buffers, clock),
// and sends inputs, hits and pings.

import { PartySocket } from "partysocket";
import { useSyncExternalStore } from "react";
import { GAME_CLOSE, GAME_PING_MS, type MatchOver, parseGameServerMessage, type Role, sameSpace } from "../../shared/net";
import { tt } from "../../shared/net/games";
import { interiorSession, interiorStore } from "../interior/interiorStore";
import { serverUrl } from "../multiplayer/config";
import { spaceFor } from "../multiplayer/space";
import { mousePose, shouldSendPose } from "./mouseInput";
import { advance, type Buffer, createPredictor, offsetFromPong, onSnapshot, type Predictor, pushSample, refused, tickNow } from "./predict";
import { myEnd, tableStore } from "./tableStore";

export type MatchView = {
  status: "off" | "connecting" | "live" | "closed";
  name: string | null;
  role: Role | null;
  seat: tt.Seat | null;
  names: [string, string];
  score: [number, number];
  server: tt.Seat | null;
  ping: number | null;
  phones: [boolean, boolean];
  away: [boolean, boolean];
  over: MatchOver | null;
  rematch: { votes: [boolean, boolean]; until: number } | null;
  pair: { url: string; code: string; expires: number } | null;
  /** The last hit the server refused, for a moment's notice. */
  refusedAt: number;
};

const OFF: MatchView = {
  status: "off",
  name: null,
  role: null,
  seat: null,
  names: ["", ""],
  score: [0, 0],
  server: null,
  ping: null,
  phones: [false, false],
  away: [false, false],
  over: null,
  rematch: null,
  pair: null,
  refusedAt: 0,
};

let view: MatchView = OFF;
const listeners = new Set<() => void>();
const set = (patch: Partial<MatchView>) => {
  view = { ...view, ...patch };
  listeners.forEach((l) => l());
};
export const matchStore = {
  get: () => view,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
export const useMatch = (): MatchView => useSyncExternalStore(matchStore.subscribe, matchStore.get);

/** Per-frame state, mutated in place. */
export const net = {
  pred: createPredictor() as Predictor,
  /** Each seat's paddle by tick, from snapshots (the opponent is drawn from this). */
  paddles: [[], []] as [Buffer<tt.PaddlePose>, Buffer<tt.PaddlePose>],
  /** The ball by tick, for spectators. */
  ball: [] as Buffer<tt.Vec3>,
  /** The newest snapshot's tick and server time, and the clock offset (server - local, ms). */
  snapTick: 0,
  snapSt: 0,
  offset: 0,
  /** The newest snapshot itself. */
  latest: null as tt.TTState | null,
  /** The player's own paddle as last drawn, and its phone's relayed pose. */
  myPose: null as tt.PaddlePose | null,
  phonePose: null as tt.PaddlePose | null,
  lastSent: null as { pose: tt.PaddlePose; at: number } | null,
};

let socket: PartySocket | null = null;
let key = "";
let pinger: ReturnType<typeof setInterval> | null = null;
let seq = 0;
let rtt = 0;

const def = tt.tableTennis;

function resetNet() {
  net.pred = createPredictor();
  net.paddles = [[], []];
  net.ball = [];
  net.latest = null;
  net.myPose = null;
  net.phonePose = null;
  net.lastSent = null;
}

function stop() {
  if (pinger) clearInterval(pinger);
  pinger = null;
  const s = socket;
  socket = null;
  key = "";
  s?.close(1000, "done");
  resetNet();
  if (view.status !== "off") set(OFF);
}

const send = (msg: object) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
};

/** The estimated server tick now (fractional). */
export const serverTick = (now: number): number => tickNow(net.snapTick, net.snapSt, net.offset, now);

function takeState(s: tt.TTState, tick: number, st: number, now: number) {
  net.latest = s;
  net.snapTick = tick;
  net.snapSt = st;
  for (const seat of [0, 1] as const) pushSample(net.paddles[seat], tick, s.paddles[seat]);
  pushSample(net.ball, tick, s.ball.p);
  if (view.role === "player" && view.seat !== null) {
    const mine = net.myPose ? { seat: view.seat, pose: net.myPose } : null;
    onSnapshot(net.pred, s, Math.floor(serverTick(now)), mine, now);
  }
  const server = s.phase === "over" ? null : s.rules.server;
  if (server !== view.server) set({ server });
}

function connect(name: string, token: string, role: Role, seat: tt.Seat | null) {
  stop();
  key = `${name}|${token}`;
  set({ ...OFF, status: "connecting", name, role, seat });
  const s = new PartySocket({ host: serverUrl(), party: "game", room: name, query: { t: token }, maxRetries: 20, minReconnectionDelay: 300, maxReconnectionDelay: 4000 });
  socket = s;
  s.addEventListener("message", (e: MessageEvent) => {
    if (socket !== s) return;
    const m = parseGameServerMessage(e.data);
    if (!m) return;
    const now = performance.now();
    switch (m.t) {
      case "welcome": {
        const st = def.decode(m.s);
        if (!st) return;
        net.offset = m.st - now;
        net.pred = createPredictor();
        set({ status: "live", role: m.role, seat: m.seat, names: m.names, score: m.score, phones: m.phones, away: m.away });
        takeState(st, m.tick, m.st, now);
        return;
      }
      case "snap": {
        const st = def.decode(m.s);
        if (st) takeState(st, m.tick, m.st, now);
        return;
      }
      case "restart": {
        const st = def.decode(m.s);
        if (!st) return;
        resetNet();
        set({ score: m.score, over: null, rematch: null });
        takeState(st, m.tick, m.st, now);
        return;
      }
      case "ev":
        if (m.score) set({ score: m.score });
        return;
      case "hit-refused":
        refused(net.pred, m.tick);
        set({ refusedAt: now });
        return;
      case "pong":
        rtt = now - m.c;
        net.offset = offsetFromPong(m.st, m.c, now);
        set({ ping: Math.round(rtt) });
        return;
      case "paddle":
        net.phonePose = m.pose;
        return;
      case "pair":
        set({ pair: { code: m.code, url: `${serverUrl()}/paddle/${m.code}`, expires: Date.now() + m.ttl } });
        return;
      case "phones":
        set({ phones: m.phones, ...(view.seat !== null && m.phones[view.seat] ? { pair: null } : {}) });
        if (view.seat !== null && !m.phones[view.seat]) net.phonePose = null;
        return;
      case "away":
        set({ away: m.away });
        return;
      case "over":
        set({ over: { winner: m.winner, score: m.score, reason: m.reason }, score: m.score });
        return;
      case "rematch":
        set({ rematch: { votes: m.votes, until: m.until } });
        return;
      case "closed":
        set({ status: "closed" });
        return;
    }
  });
  s.addEventListener("close", (e: CloseEvent) => {
    if (socket !== s) return;
    if (e.code === GAME_CLOSE.ended || e.code === GAME_CLOSE.badToken || e.code === GAME_CLOSE.replaced) {
      s.close();
      socket = null;
      set({ status: "closed" });
    }
  });
  pinger = setInterval(() => send({ t: "ping", c: performance.now(), rtt }), GAME_PING_MS);
}

/** Connects, switches or disconnects to match the table and where the player is. */
export function syncMatch() {
  const t = tableStore.get();
  if (t.mine) {
    if (key !== `${t.mine.name}|${t.mine.token}`) connect(t.mine.name, t.mine.token, "player", t.mine.seat);
    return;
  }
  const here = sameSpace(spaceFor(interiorSession.active, interiorStore.get().building, interiorSession.level), tt.TABLE_SPACE);
  if (t.match && here && myEnd(t) === null) {
    if (key !== `${t.match.name}|${t.match.spectate}`) connect(t.match.name, t.match.spectate, "spectator", null);
    return;
  }
  if (socket && view.status !== "closed") stop();
  else if (!t.match && view.status === "closed") stop();
}
tableStore.subscribe(syncMatch);
interiorStore.subscribe(syncMatch);

/** The player's paddle this frame (phone if one is live, else the mouse), sent on change. */
function ownPose(seat: tt.Seat, now: number): tt.PaddlePose {
  const phone = view.phones[seat] && net.phonePose;
  const pose = phone ? net.phonePose! : mousePose(seat, now);
  if (!phone && shouldSendPose(net.lastSent, pose, now)) {
    send({ t: "input", seq: ++seq, pose });
    net.lastSent = { pose, at: now };
  }
  return pose;
}

/** Runs the player's netcode for a frame: own paddle, prediction, hits. */
export function frame(now: number): void {
  if (view.status !== "live" || view.role !== "player" || view.seat === null || view.over) return;
  const seat = view.seat;
  const prev = net.myPose;
  const pose = ownPose(seat, now);
  net.myPose = pose;
  const claim = advance(net.pred, Math.floor(serverTick(now)), { seat, pose }, prev, now);
  if (claim) send({ t: "hit", c: claim });
}

export const leaveMatch = () => send({ t: "leave" });
export const askRematch = () => send({ t: "rematch" });
export const askPairing = () => send({ t: "pair-req" });
export const closeMatch = () => stop();
