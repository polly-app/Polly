// The Game Room's messages on the office socket (spec game-room-server): stations, their views,
// game actions and events, the day's board, and the phone pad's own small protocol. Every message
// has a guard that returns a clamped copy or null. Old clients never send these, so
// PROTOCOL_VERSION stays as it is.

import { cleanName } from "./validate";
import { MAX_MESSAGE_BYTES } from "./protocol";
import type * as chess from "./games/chess/rules";
import type * as darts from "./games/darts/rules";
import type * as bowling from "./games/bowling/rules";
import type * as draw from "./games/draw/rules";
import type { Stroke } from "./games/draw/rules";
import type { Seat } from "./games/types";

export type { Seat, SeatIndex } from "./games/types";
export type { Stroke } from "./games/draw/rules";

export const STATIONS = ["chess1", "chess2", "darts", "bowling", "draw"] as const;
export type Station = (typeof STATIONS)[number];
export const GAME_LEVEL = { id: "hq", level: 26 } as const;

export type GameKind = "chess" | "darts" | "bowling" | "draw";
export const kindOf = (st: Station): GameKind => (st === "chess1" || st === "chess2" ? "chess" : st);
export const STATION_NAMES: Record<Station, string> = { chess1: "Chess", chess2: "Chess", darts: "Darts", bowling: "Bowling", draw: "Draw & guess" };
/** Seats a station holds (draw & guess: everyone in the corner, up to the office's size). */
export const MAX_SEATS: Record<GameKind, number> = { chess: 2, darts: 4, bowling: 6, draw: 16 };

export type ChessView = chess.View;
export type DartsView = darts.View;
export type BowlingView = bowling.View;
export type DrawView = draw.View;
export type GameView = ChessView | DartsView | BowlingView | DrawView;
export type GameAction = chess.Action | darts.Action | bowling.Action | draw.Action;

export type StationOpts = { clock?: boolean; frames?: 5 | 10 };

export type StationView = {
  st: Station;
  phase: "idle" | "lobby" | "playing" | "over";
  /** Lobby or players, in turn order (chess: [white, black]). */
  seats: Seat[];
  game: GameView | null;
  /** "Sam left", shown briefly. */
  notice: string | null;
  /** Person ids at this station with a phone pad connected. */
  pads: string[];
  opts: StationOpts;
};

/** Events every game can send, besides each game's own. */
export type CommonEvent = { k: "say"; seat: number; text: string };
export type GameEvent = chess.Event | darts.Event | bowling.Event | Omit<draw.Event, "to"> | CommonEvent;

// client -> server
export type GameClientMessage =
  | { t: "g-join"; st: Station; seat?: 0 | 1 }
  | { t: "g-leave"; st: Station }
  | { t: "g-start"; st: Station; opts?: StationOpts }
  /** Seat my agent opposite me. */
  | { t: "g-agent"; st: "chess1" | "chess2"; agentId: string; name: string; look: string }
  /** The game's own Action. */
  | { t: "g-act"; st: Station; a: GameAction; asAgent?: boolean }
  /** Live aim cross (darts) or stand (bowling), at most 10 a second. */
  | { t: "g-aim"; st: "darts" | "bowling"; v: [number, number] }
  | { t: "g-pad-code" };

export type GameBest = { name: string; n: number } | null;
export type GameBoard = {
  /** UTC yyyy-mm-dd. */
  day: string;
  /** "Chess: Adi vs Sam", "Bowling: 3 playing". */
  now: { st: Station; line: string }[];
  bests: { chessWins: GameBest; bowlingHigh: GameBest; dartsCheckout: GameBest; drawTop: GameBest };
};

// server -> client
export type GameServerMessage =
  /** On every change; per person for draw & guess. */
  | { t: "g-view"; v: StationView }
  | { t: "g-event"; st: Station; ev: GameEvent }
  /** The drawing so far, on join or reload. */
  | { t: "g-strokes-all"; strokes: Stroke[] }
  | { t: "g-aim"; st: Station; who: string; v: [number, number] }
  | { t: "g-board"; b: GameBoard }
  /** code = "<officeCode>.<secret>". */
  | { t: "g-pad-code"; code: string; exp: number };

// the phone pad (its own socket to the same office room, or to the solo relay)
export type PadMode = "idle" | "darts" | "bowling" | "draw";
export type PadClientMessage = { t: "pad-hello"; secret: string } | { t: "pad-resume"; token: string } | Extract<GameClientMessage, { t: "g-act" | "g-aim" }>;

/** What the phone needs to draw a game, besides its two lines. */
export type PadBowling = {
  k: "bowling";
  /** Pins standing for the next ball (10-bit mask). */
  standing: number;
  frame: number;
  frames: number;
  ball: number;
  /** My seat (-1 watching), whose turn, and everyone's running total. */
  me: number;
  turn: number;
  players: { name: string; total: number }[];
  /** My sheet: per frame its marks, and the running totals (null until it can be counted). */
  marks: string[][];
  totals: (number | null)[];
  done: boolean;
};
export type PadDart = { at: [number, number]; label: string };
export type PadDarts = {
  k: "darts";
  me: number;
  turn: number;
  players: { name: string; left: number }[];
  /** This turn's darts, or the last turn's while the next has thrown none. */
  darts: PadDart[];
  /** `darts` are the last turn's (by `prevSeat`). */
  prev: boolean;
  prevSeat: number;
  bust: boolean;
  winner: number | null;
};
export type PadDraw = {
  k: "draw";
  phase: "choosing" | "drawing" | "reveal" | "over";
  /** I draw this round. */
  drawer: boolean;
  drawerName: string;
  /** The word: to the drawer, and to everyone in reveal and over. */
  word: string | null;
  blanks: string;
  /** The drawer's three words while choosing. */
  choices: string[] | null;
  /** The round's end on the sender's clock (`at` on the view is that clock's now). */
  deadline: number;
  round: number;
  rounds: number;
  score: number;
  /** I guessed it this round. */
  got: boolean;
  top: { name: string; n: number }[];
};
export type PadDetail = PadBowling | PadDarts | PadDraw;
export type PadView = {
  t: "pad-view";
  mode: PadMode;
  line: string;
  myTurn: boolean;
  ownerHere: boolean;
  /** A second, smaller line (the frame score, "Your turn to draw"). */
  sub?: string;
  d?: PadDetail;
  /** The game's phase: waiting in its lobby for Start, playing, or finished. */
  phase?: "lobby" | "playing" | "over";
  /** The sender's clock when sent, for deadlines. */
  at?: number;
};
export type PadServerMessage =
  | { t: "pad-ok"; token: string; name: string }
  | PadView
  /** A game event of the station the owner is in: a roll to replay, a dart that landed, a guess. */
  | { t: "pad-event"; st: "darts" | "bowling" | "draw"; ev: GameEvent }
  /** Draw & guess: the drawing so far (when a pad comes, mid-round). */
  | { t: "pad-strokes"; s: Stroke[] }
  | { t: "pad-bye"; why: "expired" | "used" | "owner-left" };

// the solo relay (spec game-room-play): a phone pad for an office with no shared room. The page
// hosts the games and talks to a small relay on the Worker; the pad speaks the pad protocol above.
export type RelayHostMessage =
  /** First: claims the relay (the first host's key is kept) or comes back to it. */
  | { t: "r-hello"; key: string; name: string }
  | { t: "g-pad-code" }
  | { t: "r-view"; v: PadView }
  | { t: "r-event"; st: "darts" | "bowling" | "draw"; ev: GameEvent };
export type RelayServerMessage =
  | { t: "r-ok" }
  /** Someone else's key holds this relay: make a new one. */
  | { t: "r-bye"; why: "taken" }
  | { t: "g-pad-code"; code: string; exp: number }
  /** How many pads are connected. */
  | { t: "r-pads"; n: number }
  /** A pad's throw, aim or stroke, as the host's own. */
  | { t: "r-input"; m: Extract<GameClientMessage, { t: "g-act" | "g-aim" }> };

// --- limits -------------------------------------------------------------------------------------

/** A pad code lives this long and works once. */
export const PAD_CODE_MS = 120_000;
export const PAD_SECRET = /^[0-9a-f]{32}$/;
/** `<officeCode>.<secret>`, the code the QR carries (a solo relay's id has the same shape). */
export const PAD_CODE = /^([0-9A-HJKMNP-TV-Z]{16})\.([0-9a-f]{32})$/;
/** A relay host's key. */
export const RELAY_KEY = /^[0-9a-f]{32}$/;
/** The relay keeps at most this many pads. */
export const RELAY_PADS_MAX = 4;
/** A host may send frames up to this size (pad views and events). */
export const RELAY_HOST_FRAME_MAX = 16 * 1024;
/** Live aim, per person. */
export const AIM_EVERY_MS = 100;
/** Stroke batches: at most this many strokes and points (x, y pairs) in one. */
export const STROKES_MAX = 24;
export const STROKE_POINTS_MAX = 240;
export const STROKE_COLOURS = 6;
export const GAME_TEXT_MAX = 140;

const PEER_ID = /^[A-Za-z0-9_-]{1,40}$/;
const AGENT_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const AVATAR_ID = /^[A-Za-z0-9_]{1,48}$/;
const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fix = (v: number, digits: number) => Number(v.toFixed(digits));
const isStation = (v: unknown): v is Station => typeof v === "string" && (STATIONS as readonly string[]).includes(v);

function parse(raw: unknown, max = MAX_MESSAGE_BYTES): Obj | null {
  if (typeof raw !== "string" || raw.length > max) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/** Control and formatting characters out, spaces folded, at most `max` characters. Null if empty. */
export function cleanGameText(v: unknown, max = GAME_TEXT_MAX): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  return Array.from(s).slice(0, max).join("").trim() || null;
}

export function cleanStroke(v: unknown): Stroke | null {
  if (!isObj(v) || !isNum(v.c) || !Array.isArray(v.p)) return null;
  const c = Math.round(v.c);
  if (c < -1 || c >= STROKE_COLOURS) return null;
  const w = v.w === 1 ? 1 : 0;
  const p: number[] = [];
  for (const n of v.p.slice(0, STROKE_POINTS_MAX * 2)) {
    if (!isNum(n)) return null;
    p.push(clamp(Math.round(n), 0, 1000));
  }
  if (p.length < 2 || p.length % 2) return null;
  return v.j === 1 ? { c, w, p, j: 1 } : { c, w, p };
}

export function cleanStrokes(v: unknown, max = STROKES_MAX): Stroke[] | null {
  if (!Array.isArray(v)) return null;
  const out: Stroke[] = [];
  for (const x of v.slice(0, max)) {
    const s = cleanStroke(x);
    if (s) out.push(s);
  }
  return out;
}

function cleanSeat(v: unknown): Seat | null {
  if (!isObj(v)) return null;
  const name = cleanName(v.name);
  if (!name) return null;
  if (v.kind === "person" && typeof v.id === "string" && PEER_ID.test(v.id)) return { kind: "person", id: v.id, name };
  if (v.kind === "agent" && typeof v.owner === "string" && PEER_ID.test(v.owner) && typeof v.agentId === "string" && AGENT_ID.test(v.agentId) && typeof v.look === "string" && AVATAR_ID.test(v.look)) {
    return { kind: "agent", owner: v.owner, agentId: v.agentId, name, look: v.look };
  }
  return null;
}

function cleanOpts(v: unknown): StationOpts {
  const out: StationOpts = {};
  if (!isObj(v)) return out;
  if (typeof v.clock === "boolean") out.clock = v.clock;
  if (v.frames === 5 || v.frames === 10) out.frames = v.frames;
  return out;
}

/** A game action for a station, clamped; null when it is not one of that game's actions. */
export function cleanAction(st: Station, v: unknown): GameAction | null {
  if (!isObj(v) || typeof v.k !== "string") return null;
  switch (kindOf(st)) {
    case "chess":
      switch (v.k) {
        case "move": {
          if (typeof v.uci !== "string" || !UCI.test(v.uci)) return null;
          const a: chess.Action = { k: "move", uci: v.uci };
          if (v.fallback === true) a.fallback = true;
          const remark = cleanGameText(v.remark);
          if (remark) a.remark = remark;
          return a;
        }
        case "draw-offer":
        case "draw-accept":
        case "draw-decline":
        case "resign":
          return { k: v.k };
        case "away":
          return { k: "away", text: v.text === null ? null : cleanGameText(v.text, 80) };
      }
      return null;
    case "darts": {
      if (v.k !== "throw" || !Array.isArray(v.aim) || v.aim.length !== 2 || !v.aim.every(isNum) || !isNum(v.power) || !isNum(v.wobble)) return null;
      const [x, y] = v.aim as number[];
      return { k: "throw", aim: [fix(clamp(x, -0.25, 0.25), 4), fix(clamp(y, -0.25, 0.25), 4)], power: fix(clamp(v.power, 0, 1), 3), wobble: fix(clamp(v.wobble, 0, 1), 3) };
    }
    case "bowling": {
      const i = v.input;
      if (v.k !== "throw" || !isObj(i) || !isNum(i.stand) || !isNum(i.aim) || !isNum(i.speed) || !isNum(i.curve)) return null;
      return { k: "throw", input: { stand: fix(clamp(i.stand, -0.45, 0.45), 4), aim: fix(clamp(i.aim, -0.12, 0.12), 4), speed: fix(clamp(i.speed, 4, 11), 3), curve: fix(clamp(i.curve, -1, 1), 3) } };
    }
    case "draw":
      switch (v.k) {
        case "pick":
          return isNum(v.i) ? { k: "pick", i: clamp(Math.round(v.i), 0, 2) } : null;
        case "guess": {
          const text = cleanGameText(v.text, 60);
          return text ? { k: "guess", text } : null;
        }
        case "strokes": {
          const s = cleanStrokes(v.s);
          return s && s.length ? { k: "strokes", s } : null;
        }
        case "clear":
        case "undo":
          return { k: v.k };
      }
      return null;
  }
}

function readGameClient(m: Obj): GameClientMessage | null {
  switch (m.t) {
    case "g-join": {
      if (!isStation(m.st)) return null;
      const out: GameClientMessage = { t: "g-join", st: m.st };
      if (m.seat === 0 || m.seat === 1) out.seat = m.seat;
      return out;
    }
    case "g-leave":
      return isStation(m.st) ? { t: "g-leave", st: m.st } : null;
    case "g-start": {
      if (!isStation(m.st)) return null;
      const out: GameClientMessage = { t: "g-start", st: m.st };
      if (m.opts !== undefined) out.opts = cleanOpts(m.opts);
      return out;
    }
    case "g-agent": {
      if ((m.st !== "chess1" && m.st !== "chess2") || typeof m.agentId !== "string" || !AGENT_ID.test(m.agentId)) return null;
      const name = cleanName(m.name);
      if (!name || typeof m.look !== "string" || !AVATAR_ID.test(m.look)) return null;
      return { t: "g-agent", st: m.st, agentId: m.agentId, name, look: m.look };
    }
    case "g-act": {
      if (!isStation(m.st)) return null;
      const a = cleanAction(m.st, m.a);
      if (!a) return null;
      const out: GameClientMessage = { t: "g-act", st: m.st, a };
      if (m.asAgent === true) out.asAgent = true;
      return out;
    }
    case "g-aim": {
      if ((m.st !== "darts" && m.st !== "bowling") || !Array.isArray(m.v) || m.v.length !== 2 || !m.v.every(isNum)) return null;
      const [x, y] = m.v as number[];
      const v: [number, number] = m.st === "darts" ? [fix(clamp(x, -0.25, 0.25), 4), fix(clamp(y, -0.25, 0.25), 4)] : [fix(clamp(x, -0.45, 0.45), 4), fix(clamp(y, -1, 1), 4)];
      return { t: "g-aim", st: m.st, v };
    }
    case "g-pad-code":
      return { t: "g-pad-code" };
  }
  return null;
}

/** Game messages a person sends on the office socket; null for anything else. */
export function parseGameClientMessage(raw: unknown): GameClientMessage | null {
  const m = parse(raw);
  if (!m || typeof m.t !== "string" || !m.t.startsWith("g-")) return null;
  return readGameClient(m);
}

/** What a phone pad may send: pairing, and its owner's throws, aim and strokes. */
export function parsePadClientMessage(raw: unknown): PadClientMessage | null {
  const m = parse(raw);
  if (!m || typeof m.t !== "string") return null;
  if (m.t === "pad-hello") return typeof m.secret === "string" && PAD_SECRET.test(m.secret) ? { t: "pad-hello", secret: m.secret } : null;
  if (m.t === "pad-resume") return typeof m.token === "string" && PAD_SECRET.test(m.token) ? { t: "pad-resume", token: m.token } : null;
  if (m.t !== "g-act" && m.t !== "g-aim") return null;
  const g = readGameClient(m);
  return g && (g.t === "g-act" || g.t === "g-aim") ? g : null;
}

// --- server -> client ---------------------------------------------------------------------------

const PHASES = ["idle", "lobby", "playing", "over"] as const;
/** Deep copy of plain JSON (views from our own server; shape checked at the top only). */
const copy = <T>(v: unknown): T => JSON.parse(JSON.stringify(v)) as T;

function cleanStationView(v: unknown): StationView | null {
  if (!isObj(v) || !isStation(v.st) || typeof v.phase !== "string" || !(PHASES as readonly string[]).includes(v.phase) || !Array.isArray(v.seats)) return null;
  const seats = v.seats.map(cleanSeat).filter((s): s is Seat => s !== null);
  const pads = Array.isArray(v.pads) ? v.pads.filter((x): x is string => typeof x === "string" && PEER_ID.test(x)) : [];
  return {
    st: v.st,
    phase: v.phase as StationView["phase"],
    seats,
    game: isObj(v.game) ? copy<GameView>(v.game) : null,
    notice: cleanGameText(v.notice, 80),
    pads,
    opts: cleanOpts(v.opts),
  };
}

function cleanBest(v: unknown): GameBest {
  if (!isObj(v) || !isNum(v.n)) return null;
  const name = cleanName(v.name);
  return name ? { name, n: v.n } : null;
}

function cleanBoard(v: unknown): GameBoard | null {
  if (!isObj(v) || typeof v.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.day) || !Array.isArray(v.now) || !isObj(v.bests)) return null;
  const now = v.now.filter((x): x is Obj => isObj(x) && isStation(x.st)).map((x) => ({ st: x.st as Station, line: cleanGameText(x.line, 80) ?? "" }));
  const b = v.bests;
  return { day: v.day, now, bests: { chessWins: cleanBest(b.chessWins), bowlingHigh: cleanBest(b.bowlingHigh), dartsCheckout: cleanBest(b.dartsCheckout), drawTop: cleanBest(b.drawTop) } };
}

/** Game messages from the server on the office socket; null for anything else. */
export function parseGameServerMessage(raw: unknown): GameServerMessage | null {
  const m = parse(raw, 1 << 20);
  if (!m || typeof m.t !== "string") return null;
  switch (m.t) {
    case "g-view": {
      const v = cleanStationView(m.v);
      return v ? { t: "g-view", v } : null;
    }
    case "g-event":
      return isStation(m.st) && isObj(m.ev) && typeof m.ev.k === "string" ? { t: "g-event", st: m.st, ev: copy<GameEvent>(m.ev) } : null;
    case "g-strokes-all": {
      const strokes = cleanStrokes(m.strokes, 4000);
      return strokes ? { t: "g-strokes-all", strokes } : null;
    }
    case "g-aim":
      if (!isStation(m.st) || typeof m.who !== "string" || !PEER_ID.test(m.who) || !Array.isArray(m.v) || m.v.length !== 2 || !m.v.every(isNum)) return null;
      return { t: "g-aim", st: m.st, who: m.who, v: [m.v[0] as number, m.v[1] as number] };
    case "g-board": {
      const b = cleanBoard(m.b);
      return b ? { t: "g-board", b } : null;
    }
    case "g-pad-code":
      return typeof m.code === "string" && PAD_CODE.test(m.code) && isNum(m.exp) ? { t: "g-pad-code", code: m.code, exp: m.exp } : null;
  }
  return null;
}

const PAD_MODES: readonly PadMode[] = ["idle", "darts", "bowling", "draw"];
const PAD_STATIONS = ["darts", "bowling", "draw"] as const;
const DRAW_PHASES = ["choosing", "drawing", "reveal", "over"] as const;
const int = (v: unknown, lo: number, hi: number, d = lo): number => (isNum(v) ? clamp(Math.round(v), lo, hi) : d);
const nameOr = (v: unknown, d = "Someone"): string => cleanName(v) ?? d;
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);

function cleanPadDetail(v: unknown): PadDetail | null {
  if (!isObj(v)) return null;
  switch (v.k) {
    case "bowling": {
      const players = list(v.players, MAX_SEATS.bowling).map((p) => (isObj(p) ? { name: nameOr(p.name), total: int(p.total, 0, 300) } : { name: "Someone", total: 0 }));
      const marks = list(v.marks, 10).map((f) => list(f, 3).map((x) => (typeof x === "string" && /^(X|\/|-|[0-9])$/.test(x) ? x : "-")));
      const totals = list(v.totals, 10).map((x) => (isNum(x) ? clamp(Math.round(x), 0, 300) : null));
      return {
        k: "bowling",
        standing: int(v.standing, 0, 0x3ff),
        frame: int(v.frame, 0, 9),
        frames: v.frames === 5 ? 5 : 10,
        ball: int(v.ball, 1, 3, 1),
        me: int(v.me, -1, MAX_SEATS.bowling - 1, -1),
        turn: int(v.turn, 0, MAX_SEATS.bowling - 1),
        players,
        marks,
        totals,
        done: v.done === true,
      };
    }
    case "darts": {
      const players = list(v.players, MAX_SEATS.darts).map((p) => (isObj(p) ? { name: nameOr(p.name), left: int(p.left, 0, 999) } : { name: "Someone", left: 0 }));
      const darts = list(v.darts, 3)
        .filter((d): d is Obj => isObj(d) && Array.isArray(d.at) && d.at.length === 2 && d.at.every(isNum))
        .map((d) => {
          const [x, y] = d.at as number[];
          return { at: [fix(clamp(x, -0.5, 0.5), 4), fix(clamp(y, -0.5, 0.5), 4)] as [number, number], label: cleanGameText(d.label, 8) ?? "" };
        });
      return {
        k: "darts",
        me: int(v.me, -1, MAX_SEATS.darts - 1, -1),
        turn: int(v.turn, 0, MAX_SEATS.darts - 1),
        players,
        darts,
        prev: v.prev === true,
        prevSeat: int(v.prevSeat, 0, MAX_SEATS.darts - 1),
        bust: v.bust === true,
        winner: isNum(v.winner) ? int(v.winner, 0, MAX_SEATS.darts - 1) : null,
      };
    }
    case "draw": {
      if (typeof v.phase !== "string" || !(DRAW_PHASES as readonly string[]).includes(v.phase)) return null;
      const choices = Array.isArray(v.choices) ? v.choices.slice(0, 3).map((c) => cleanGameText(c, 40) ?? "") : null;
      const top = list(v.top, 3).map((p) => (isObj(p) ? { name: nameOr(p.name), n: int(p.n, 0, 100000) } : { name: "Someone", n: 0 }));
      return {
        k: "draw",
        phase: v.phase as PadDraw["phase"],
        drawer: v.drawer === true,
        drawerName: nameOr(v.drawerName),
        word: cleanGameText(v.word, 40),
        blanks: cleanGameText(v.blanks, 120) ?? "",
        choices,
        deadline: isNum(v.deadline) ? v.deadline : 0,
        round: int(v.round, 0, 99),
        rounds: int(v.rounds, 0, 99),
        score: int(v.score, 0, 100000),
        got: v.got === true,
        top,
      };
    }
  }
  return null;
}

/** A pad view, clamped (the relay checks what a host sends with it too). */
export function cleanPadView(m: unknown): PadView | null {
  if (!isObj(m) || typeof m.mode !== "string" || !(PAD_MODES as readonly string[]).includes(m.mode)) return null;
  const out: PadView = { t: "pad-view", mode: m.mode as PadMode, line: cleanGameText(m.line, 120) ?? "", myTurn: m.myTurn === true, ownerHere: m.ownerHere === true };
  const sub = cleanGameText(m.sub, 120);
  if (sub) out.sub = sub;
  const d = m.d === undefined ? null : cleanPadDetail(m.d);
  if (d) out.d = d;
  if (m.phase === "lobby" || m.phase === "playing" || m.phase === "over") out.phase = m.phase;
  if (isNum(m.at)) out.at = m.at;
  return out;
}

/** A pad's whole drawing in one frame stays under this many characters of JSON. */
export const PAD_STROKES_CHARS = 56_000;

/** The latest strokes that fit one pad frame (the oldest drop first). */
export function padStrokesFit(strokes: readonly Stroke[], max = PAD_STROKES_CHARS): Stroke[] {
  let size = 0;
  let i = strokes.length;
  while (i > 0) {
    const n = JSON.stringify(strokes[i - 1]).length + 1;
    if (size + n > max) break;
    size += n;
    i--;
  }
  return strokes.slice(i);
}

/** A game event for a pad: its station, and an event with a kind (shape checked at the top only). */
function cleanPadEvent(m: Obj): { st: "darts" | "bowling" | "draw"; ev: GameEvent } | null {
  if (typeof m.st !== "string" || !(PAD_STATIONS as readonly string[]).includes(m.st) || !isObj(m.ev) || typeof m.ev.k !== "string") return null;
  return { st: m.st as "darts" | "bowling" | "draw", ev: copy<GameEvent>(m.ev) };
}

/** What the pad page accepts from the server. */
export function parsePadServerMessage(raw: unknown): PadServerMessage | null {
  const m = parse(raw, 64 * 1024);
  if (!m) return null;
  switch (m.t) {
    case "pad-ok": {
      const name = cleanName(m.name);
      return typeof m.token === "string" && PAD_SECRET.test(m.token) && name ? { t: "pad-ok", token: m.token, name } : null;
    }
    case "pad-view":
      return cleanPadView(m);
    case "pad-event": {
      const e = cleanPadEvent(m);
      return e ? { t: "pad-event", ...e } : null;
    }
    case "pad-strokes": {
      const strokes = cleanStrokes(m.s, 4000);
      return strokes ? { t: "pad-strokes", s: strokes } : null;
    }
    case "pad-bye":
      return m.why === "expired" || m.why === "used" || m.why === "owner-left" ? { t: "pad-bye", why: m.why } : null;
  }
  return null;
}

/** What a relay host may send (the relay's side). */
export function parseRelayHostMessage(raw: unknown): RelayHostMessage | null {
  const m = parse(raw, RELAY_HOST_FRAME_MAX);
  if (!m) return null;
  switch (m.t) {
    case "r-hello": {
      const name = cleanName(m.name) ?? "You";
      return typeof m.key === "string" && RELAY_KEY.test(m.key) ? { t: "r-hello", key: m.key, name } : null;
    }
    case "g-pad-code":
      return { t: "g-pad-code" };
    case "r-view": {
      const v = cleanPadView(m.v);
      return v ? { t: "r-view", v } : null;
    }
    case "r-event": {
      const e = cleanPadEvent(m);
      return e ? { t: "r-event", ...e } : null;
    }
  }
  return null;
}

/** What the relay sends its host (the page's side). */
export function parseRelayServerMessage(raw: unknown): RelayServerMessage | null {
  const m = parse(raw);
  if (!m) return null;
  switch (m.t) {
    case "r-ok":
      return { t: "r-ok" };
    case "r-bye":
      return m.why === "taken" ? { t: "r-bye", why: "taken" } : null;
    case "g-pad-code":
      return typeof m.code === "string" && PAD_CODE.test(m.code) && isNum(m.exp) ? { t: "g-pad-code", code: m.code, exp: m.exp } : null;
    case "r-pads":
      return { t: "r-pads", n: int(m.n, 0, RELAY_PADS_MAX) };
    case "r-input": {
      if (!isObj(m.m) || (m.m.t !== "g-act" && m.m.t !== "g-aim")) return null;
      const g = readGameClient(m.m);
      return g && (g.t === "g-act" || g.t === "g-aim") ? { t: "r-input", m: g } : null;
    }
  }
  return null;
}
