// The game floor's messages: taking an end of the table on the office socket, and everything on a
// match's own socket (the GameRoom). Pure TypeScript, shared by the web office, the phone paddle
// page and the Worker. Game states travel encoded by their game's codec (`games/`), so this file
// only knows them as `unknown`.

// --- Office socket: the table ------------------------------------------------------------------

/** Who stands at each end of the table (person ids), and the match running there, if any. */
export type TableInfo = {
  ends: [string | null, string | null];
  /** `spectate` is a read-only ticket anyone in the office may use to watch. */
  match: { name: string; game: string; spectate: string } | null;
};

export type TableTakeMsg = { t: "table-take"; end: 0 | 1 };
export type TableLeaveMsg = { t: "table-leave" };
export type TableClientMessage = TableTakeMsg | TableLeaveMsg;

export type TableMsg = { t: "table" } & TableInfo;
/** Sent only to the two players when their match starts: where to connect and as which seat. */
export type MatchMsg = { t: "match"; name: string; game: string; seat: 0 | 1; token: string };
export type TableServerMessage = TableMsg | MatchMsg;

/** How close (metres, on the floor) a person must stand to an end to take it. */
export const TAKE_RADIUS = 2;

// --- Match socket (GameRoom) -------------------------------------------------------------------

/** A match's name: 12 lowercase letters and digits. Also the GameRoom's Durable Object name. */
export const MATCH_NAME = /^[a-z0-9]{12}$/;
/** Seat, phone and spectate tokens. */
export const MATCH_TOKEN = /^[A-Za-z0-9_-]{16,64}$/;
/** A phone pairing code: the match name, a dash, 10 more characters. */
export const PAIR_CODE = /^([a-z0-9]{12})-([a-z0-9]{10})$/;
export const PAIR_TTL_MS = 120_000;

/** Players' and phones' messages per second per socket (inputs at 30 Hz plus hits and pings). */
export const GAME_RATE = 40;
export const GAME_BURST = 50;
export const GAME_PING_MS = 1000;
/** A player away this long forfeits. */
export const FORFEIT_MS = 10_000;
/** After a match is won, how long a rematch is offered. */
export const REMATCH_MS = 30_000;
/** Most of the delay a point waits for a late hit claim (ms). */
export const POINT_GRACE_MAX_MS = 250;
export const POINT_GRACE_BASE_MS = 150;

export const GAME_CLOSE = { badToken: 4020, ended: 4021, replaced: 4022, tooFast: 4023 } as const;

export type Role = "player" | "phone" | "spectator";
export type Vec3 = [number, number, number];
export type Pose = { p: Vec3; n: Vec3; v: Vec3 };

// client -> GameRoom
export type GameClientMessage =
  | { t: "input"; seq: number; pose: unknown }
  | { t: "pin"; seq: number; q: unknown; rate: unknown }
  | { t: "hit"; c: unknown }
  | { t: "ping"; c: number; rtt: number }
  | { t: "leave" }
  | { t: "rematch" }
  | { t: "pair-req" };

export type MatchOver = { winner: 0 | 1 | null; score: [number, number]; reason: "won" | "forfeit" | "abandoned" };

// GameRoom -> client
export type GameServerMessage =
  | {
      t: "welcome";
      game: string;
      role: Role;
      seat: 0 | 1 | null;
      names: [string, string];
      tick: number;
      st: number;
      s: unknown;
      score: [number, number];
      phones: [boolean, boolean];
      away: [boolean, boolean];
    }
  | { t: "snap"; tick: number; st: number; s: unknown }
  | { t: "ev"; tick: number; e: unknown[]; score?: [number, number] }
  | { t: "hit-refused"; tick: number; why: string }
  | { t: "pong"; c: number; st: number; tick: number }
  | { t: "paddle"; seq: number; pose: Pose }
  | { t: "pair"; code: string; ttl: number }
  | { t: "phones"; phones: [boolean, boolean] }
  | { t: "away"; away: [boolean, boolean] }
  | ({ t: "over" } & MatchOver)
  | { t: "rematch"; votes: [boolean, boolean]; until: number }
  | { t: "restart"; tick: number; st: number; s: unknown; score: [number, number] }
  | { t: "closed"; why: string };

// --- Guards ------------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isSeat = (v: unknown): v is 0 | 1 => v === 0 || v === 1;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const GAME_ID = /^[a-z0-9-]{1,32}$/;
const MAX_GAME_MESSAGE = 1024;

function parse(raw: unknown, max = Infinity): Obj | null {
  if (typeof raw !== "string" || raw.length > max) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

const endsOf = (v: unknown): [string | null, string | null] | null =>
  Array.isArray(v) && v.length === 2 && v.every((x) => x === null || (typeof x === "string" && ID.test(x))) ? [v[0], v[1]] : null;

/** Table messages a client sends on the office socket; null for anything else. */
export function parseTableClientMessage(raw: unknown): TableClientMessage | null {
  const m = parse(raw, 256);
  if (!m) return null;
  if (m.t === "table-take" && isSeat(m.end)) return { t: "table-take", end: m.end };
  if (m.t === "table-leave") return { t: "table-leave" };
  return null;
}

/** Table messages from the server on the office socket; null for anything else. */
export function parseTableServerMessage(raw: unknown): TableServerMessage | null {
  const m = parse(raw);
  if (!m) return null;
  if (m.t === "table") {
    const ends = endsOf(m.ends);
    if (!ends) return null;
    if (m.match === null) return { t: "table", ends, match: null };
    const x = m.match;
    if (!isObj(x) || typeof x.name !== "string" || !MATCH_NAME.test(x.name) || typeof x.game !== "string" || !GAME_ID.test(x.game) || typeof x.spectate !== "string" || !MATCH_TOKEN.test(x.spectate)) return null;
    return { t: "table", ends, match: { name: x.name, game: x.game, spectate: x.spectate } };
  }
  if (m.t === "match") {
    if (typeof m.name !== "string" || !MATCH_NAME.test(m.name) || typeof m.game !== "string" || !GAME_ID.test(m.game)) return null;
    if (!isSeat(m.seat) || typeof m.token !== "string" || !MATCH_TOKEN.test(m.token)) return null;
    return { t: "match", name: m.name, game: m.game, seat: m.seat, token: m.token };
  }
  return null;
}

/** What a GameRoom accepts. Payloads (`pose`, `q`, `c`) are checked by the game's own guards. */
export function parseGameClientMessage(raw: unknown): GameClientMessage | null {
  const m = parse(raw, MAX_GAME_MESSAGE);
  if (!m) return null;
  switch (m.t) {
    case "input":
      return isNum(m.seq) ? { t: "input", seq: m.seq, pose: m.pose } : null;
    case "pin":
      return isNum(m.seq) ? { t: "pin", seq: m.seq, q: m.q, rate: m.rate } : null;
    case "hit":
      return { t: "hit", c: m.c };
    case "ping":
      return isNum(m.c) ? { t: "ping", c: m.c, rtt: isNum(m.rtt) ? Math.min(2000, Math.max(0, m.rtt)) : 0 } : null;
    case "leave":
    case "rematch":
    case "pair-req":
      return { t: m.t };
    default:
      return null;
  }
}

const score = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isInteger(x) && (x as number) >= 0) ? [v[0], v[1]] : null);
const bools = (v: unknown): [boolean, boolean] | null => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "boolean") ? [v[0], v[1]] : null);
const vec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNum);

/** What a client accepts from a GameRoom; game states stay `unknown` for the game's `decode`. */
export function parseGameServerMessage(raw: unknown): GameServerMessage | null {
  const m = parse(raw);
  if (!m) return null;
  switch (m.t) {
    case "welcome": {
      const sc = score(m.score);
      const phones = bools(m.phones);
      const away = bools(m.away);
      const role = m.role;
      if (typeof m.game !== "string" || !isNum(m.tick) || !isNum(m.st) || !sc || !phones || !away) return null;
      if (role !== "player" && role !== "phone" && role !== "spectator") return null;
      if (!(m.seat === null || isSeat(m.seat))) return null;
      if (!Array.isArray(m.names) || m.names.length !== 2 || !m.names.every((n) => typeof n === "string")) return null;
      return { t: "welcome", game: m.game, role, seat: m.seat, names: [String(m.names[0]).slice(0, 24), String(m.names[1]).slice(0, 24)], tick: m.tick, st: m.st, s: m.s, score: sc, phones, away };
    }
    case "snap":
      return isNum(m.tick) && isNum(m.st) ? { t: "snap", tick: m.tick, st: m.st, s: m.s } : null;
    case "restart": {
      const sc = score(m.score);
      return isNum(m.tick) && isNum(m.st) && sc ? { t: "restart", tick: m.tick, st: m.st, s: m.s, score: sc } : null;
    }
    case "ev": {
      if (!isNum(m.tick) || !Array.isArray(m.e)) return null;
      const sc = m.score === undefined ? undefined : score(m.score);
      if (sc === null) return null;
      return { t: "ev", tick: m.tick, e: m.e, ...(sc ? { score: sc } : {}) };
    }
    case "hit-refused":
      return isNum(m.tick) && typeof m.why === "string" ? { t: "hit-refused", tick: m.tick, why: m.why.slice(0, 64) } : null;
    case "pong":
      return isNum(m.c) && isNum(m.st) && isNum(m.tick) ? { t: "pong", c: m.c, st: m.st, tick: m.tick } : null;
    case "paddle": {
      const p = m.pose;
      if (!isNum(m.seq) || !isObj(p) || !vec(p.p) || !vec(p.n) || !vec(p.v)) return null;
      return { t: "paddle", seq: m.seq, pose: { p: p.p, n: p.n, v: p.v } };
    }
    case "pair":
      return typeof m.code === "string" && PAIR_CODE.test(m.code) && isNum(m.ttl) ? { t: "pair", code: m.code, ttl: m.ttl } : null;
    case "phones": {
      const phones = bools(m.phones);
      return phones ? { t: "phones", phones } : null;
    }
    case "away": {
      const away = bools(m.away);
      return away ? { t: "away", away } : null;
    }
    case "over": {
      const sc = score(m.score);
      if (!sc || !(m.winner === null || isSeat(m.winner))) return null;
      if (m.reason !== "won" && m.reason !== "forfeit" && m.reason !== "abandoned") return null;
      return { t: "over", winner: m.winner, score: sc, reason: m.reason };
    }
    case "rematch": {
      const votes = bools(m.votes);
      return votes && isNum(m.until) ? { t: "rematch", votes, until: m.until } : null;
    }
    case "closed":
      return typeof m.why === "string" ? { t: "closed", why: m.why.slice(0, 64) } : null;
    default:
      return null;
  }
}
