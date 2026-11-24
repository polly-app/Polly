// Chess (spec game-room-server): chess.js (BSD-2) for legal moves and every end condition; this
// file keeps the game's state, the draw offer, resign, the optional 10-minute clock and an
// agent's "away" pause. Moves travel in UCI (`e2e4`, `e7e8q`). Pure: no DOM or Workers types.

import { Chess } from "chess.js";
import type { Seat, SeatIndex, Step } from "../types";

export type Side = "w" | "b";
export type Why = "mate" | "stalemate" | "repetition" | "fifty" | "material" | "resign" | "time" | "agreed" | "left";
export type Result = { winner: Side | null; why: Why };

export type State = {
  fen: string;
  uci: string[];
  san: string[];
  /** Indexes into `uci` of moves an agent made by the fallback (a random legal move). */
  fallback: number[];
  result: Result | null;
  drawOffer: Side | null;
  /** Milliseconds left each, and when the side to move started thinking. */
  clock: null | { w: number; b: number; turnStart: number };
  /** An agent away on real work: its turn is paused with a short line. */
  away: null | { side: Side; text: string };
};

export type Action =
  | { k: "move"; uci: string; fallback?: boolean; remark?: string }
  | { k: "draw-offer" }
  | { k: "draw-accept" }
  | { k: "draw-decline" }
  | { k: "resign" }
  | { k: "away"; text: string | null };

export type Event =
  | { k: "move"; seat: SeatIndex; uci: string; san: string; fallback: boolean }
  | { k: "say"; seat: SeatIndex; text: string }
  | { k: "draw-offer"; seat: SeatIndex }
  | { k: "draw-decline"; seat: SeatIndex }
  | { k: "over"; result: Result };

export type Opts = { clock?: boolean };

export type View = State & { turn: Side; check: boolean; last: [string, string] | null; moves: number };

export const CLOCK_MS = 10 * 60_000;
export const REMARK_MAX = 140;
export const AWAY_MAX = 80;
export const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const START = new Chess().fen();

const sideOf = (seat: SeatIndex): Side => (seat === 0 ? "w" : "b");
const other = (s: Side): Side => (s === "w" ? "b" : "w");

/** The chess.js game for a state, rebuilt from the start and the moves (so repetition counts). */
const cache = new WeakMap<State, Chess>();
function board(s: State): Chess {
  let g = cache.get(s);
  if (!g) {
    g = new Chess(START);
    for (const m of s.uci) g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    cache.set(s, g);
  }
  return g;
}

export function init(_seats: Seat[], opts: Opts, _seed: number, now: number): State {
  return {
    fen: START,
    uci: [],
    san: [],
    fallback: [],
    result: null,
    drawOffer: null,
    clock: opts.clock ? { w: CLOCK_MS, b: CLOCK_MS, turnStart: now } : null,
    away: null,
  };
}

export const turnOf = (s: State): Side => (s.fen.split(" ")[1] === "b" ? "b" : "w");

/** Whether a side still has enough to mate (for a flag fall): more than a bare king or king and one minor piece. */
export function canMate(fen: string, side: Side): boolean {
  const placement = fen.split(" ")[0];
  const mine = [...placement].filter((c) => (side === "w" ? /[PNBRQ]/.test(c) : /[pnbrq]/.test(c)));
  if (mine.some((c) => /[pPrRqQ]/.test(c))) return true;
  return mine.length >= 2;
}

/** The end condition chess.js sees on the board, if any. */
function boardResult(g: Chess): Result | null {
  if (g.isCheckmate()) return { winner: other(g.turn()), why: "mate" };
  if (g.isStalemate()) return { winner: null, why: "stalemate" };
  if (g.isInsufficientMaterial()) return { winner: null, why: "material" };
  if (g.isThreefoldRepetition()) return { winner: null, why: "repetition" };
  if (g.isDrawByFiftyMoves()) return { winner: null, why: "fifty" };
  return null;
}

/** Banks the side to move's thinking time (unless it is paused away). */
function bank(s: State, now: number): State["clock"] {
  if (!s.clock) return null;
  const side = turnOf(s);
  if (s.away?.side === side) return { ...s.clock, turnStart: now };
  return { ...s.clock, [side]: s.clock[side] - Math.max(0, now - s.clock.turnStart), turnStart: now };
}

export function apply(s: State, by: SeatIndex, a: Action, now: number): Step<State, Event> {
  if (s.result || (by !== 0 && by !== 1)) return null;
  const me = sideOf(by);
  switch (a.k) {
    case "move": {
      if (turnOf(s) !== me || !UCI.test(a.uci)) return null;
      const g = board(s);
      let m;
      try {
        m = g.move({ from: a.uci.slice(0, 2), to: a.uci.slice(2, 4), promotion: a.uci[4] });
      } catch {
        return null;
      }
      const clock = bank(s, now);
      if (clock && clock[me] <= 0) {
        // Flag fell before the move landed: the tick decides, the move does not count.
        g.undo();
        return null;
      }
      const fallback = a.fallback ? [...s.fallback, s.uci.length] : s.fallback;
      const n: State = { ...s, fen: g.fen(), uci: [...s.uci, m.lan], san: [...s.san, m.san], fallback, drawOffer: null, clock, away: null, result: boardResult(g) };
      cache.delete(s);
      cache.set(n, g);
      const events: Event[] = [{ k: "move", seat: by, uci: m.lan, san: m.san, fallback: !!a.fallback }];
      const remark = a.remark?.trim().slice(0, REMARK_MAX);
      if (remark) events.push({ k: "say", seat: by, text: remark });
      if (n.result) events.push({ k: "over", result: n.result });
      return { s: n, events };
    }
    case "draw-offer":
      if (s.drawOffer) return null;
      return { s: { ...s, drawOffer: me }, events: [{ k: "draw-offer", seat: by }] };
    case "draw-accept": {
      if (s.drawOffer !== other(me)) return null;
      const result: Result = { winner: null, why: "agreed" };
      return { s: { ...s, drawOffer: null, result, clock: bank(s, now) }, events: [{ k: "over", result }] };
    }
    case "draw-decline":
      if (s.drawOffer !== other(me)) return null;
      return { s: { ...s, drawOffer: null }, events: [{ k: "draw-decline", seat: by }] };
    case "resign":
      return end(s, me, "resign", now);
    case "away": {
      if (turnOf(s) !== me) return null;
      const text = a.text?.trim().slice(0, AWAY_MAX) || null;
      if (!text && !s.away) return null;
      const clock = bank(s, now);
      return { s: { ...s, clock, away: text ? { side: me, text } : null }, events: [] };
    }
  }
}

/** Ends the game against `loser` (resign, left). */
export function end(s: State, loser: Side | null, why: Why, now: number): { s: State; events: Event[] } {
  const result: Result = { winner: loser ? other(loser) : null, why };
  return { s: { ...s, result, drawOffer: null, clock: s.result ? s.clock : bank(s, now) }, events: [{ k: "over", result }] };
}

/** When the side to move runs out of time, if the clock runs. */
export function nextDeadline(s: State): number | null {
  if (!s.clock || s.result) return null;
  const side = turnOf(s);
  if (s.away?.side === side) return null;
  return s.clock.turnStart + s.clock[side];
}

/** Flag fall: the side to move loses on time, or draws when the other side cannot mate. */
export function tick(s: State, now: number): Step<State, Event> {
  const at = nextDeadline(s);
  if (at === null || now < at) return null;
  const side = turnOf(s);
  const clock = { ...s.clock!, [side]: 0, turnStart: now };
  const result: Result = canMate(s.fen, other(side)) ? { winner: other(side), why: "time" } : { winner: null, why: "time" };
  return { s: { ...s, clock, result, drawOffer: null }, events: [{ k: "over", result }] };
}

/** The legal moves now, for the agent bridge. */
export function legal(s: State): { uci: string[]; san: string[] } {
  if (s.result) return { uci: [], san: [] };
  const ms = board(s).moves({ verbose: true });
  return { uci: ms.map((m) => m.lan), san: ms.map((m) => m.san) };
}

/** Chess has no secrets: everyone sees everything, plus whose turn and the last move. */
export function view(s: State): View {
  const last = s.uci.length ? s.uci[s.uci.length - 1] : null;
  return { ...s, turn: turnOf(s), check: board(s).isCheck(), last: last ? [last.slice(0, 2), last.slice(2, 4)] : null, moves: s.uci.length };
}
