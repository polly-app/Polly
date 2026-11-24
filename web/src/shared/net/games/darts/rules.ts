// Darts 301 (spec game-room-server): 2 to 4 players, three darts a turn, from 301 down. Exactly 0
// wins; below 0 is a bust and the turn scores nothing; no double needed. The server lands each
// dart from the thrower's aim, power and wobble with the state's seed.

import { makeRng } from "../rand";
import type { Seat, SeatIndex, Step } from "../types";
import { AIM_LIMIT, land, scoreAt } from "./board";

export const START_SCORE = 301;
export const DARTS_PER_TURN = 3;

export type Dart = { at: [number, number]; label: string; points: number };

export type State = {
  players: number;
  scores: number[];
  turn: number;
  /** This turn's darts so far. */
  darts: Dart[];
  turnStartScore: number;
  bust: boolean;
  winner: number | null;
  /** The winning checkout (what was left at the turn's start). */
  best: number | null;
  seed: number;
  /** The last finished turn, so screens can still show it. */
  prev: { seat: number; darts: Dart[]; bust: boolean } | null;
};

export type Action = { k: "throw"; aim: [number, number]; power: number; wobble: number };

export type Event =
  | { k: "dart"; seat: SeatIndex; at: [number, number]; label: string; points: number; bust: boolean; next: SeatIndex; win: boolean }
  | { k: "over"; winner: SeatIndex | null };

export type View = State;

export function init(seats: Seat[], _opts: unknown, seed: number): State {
  const n = Math.max(1, Math.min(4, seats.length));
  return { players: n, scores: Array(n).fill(START_SCORE), turn: 0, darts: [], turnStartScore: START_SCORE, bust: false, winner: null, best: null, seed, prev: null };
}

export function apply(s: State, by: SeatIndex, a: Action): Step<State, Event> {
  if (s.winner !== null || by !== s.turn) return null;
  const rng = makeRng(s.seed);
  const at = land(a.aim, a.power, a.wobble, rng);
  const hit = scoreAt(at[0], at[1]);
  const before = s.scores[by];
  const left = before - hit.points;
  const dart: Dart = { at, label: hit.label, points: hit.points };
  const darts = [...s.darts, dart];
  const scores = [...s.scores];
  let { turn, turnStartScore, prev } = s;
  let winner: number | null = null;
  let best: number | null = s.best;
  const bust = left < 0;
  const win = left === 0;
  if (bust) scores[by] = s.turnStartScore;
  else scores[by] = left;
  let nextDarts = darts;
  if (win) {
    winner = by;
    best = s.turnStartScore;
    prev = { seat: by, darts, bust: false };
  } else if (bust || darts.length >= DARTS_PER_TURN) {
    prev = { seat: by, darts, bust };
    turn = (by + 1) % s.players;
    turnStartScore = scores[turn];
    nextDarts = [];
  }
  const n: State = { ...s, scores, turn, darts: nextDarts, turnStartScore, bust, winner, best, prev, seed: rng.seed() };
  const events: Event[] = [{ k: "dart", seat: by, at, label: hit.label, points: bust ? 0 : hit.points, bust, next: turn, win }];
  if (win) events.push({ k: "over", winner: by });
  return { s: n, events };
}

/** A player left: they are taken out; with one left that one wins. */
export function drop(s: State, seat: SeatIndex): { s: State; events: Event[] } {
  if (s.winner !== null || seat < 0 || seat >= s.players) return { s, events: [] };
  const scores = s.scores.filter((_, i) => i !== seat);
  const players = s.players - 1;
  if (players <= 1) {
    const n: State = { ...s, players, scores, turn: 0, darts: [], winner: players === 1 ? 0 : null };
    return { s: n, events: [{ k: "over", winner: n.winner }] };
  }
  let turn = s.turn;
  let darts = s.darts;
  let turnStartScore = s.turnStartScore;
  if (seat === s.turn) {
    turn = seat % players;
    darts = [];
    turnStartScore = scores[turn];
  } else if (seat < s.turn) turn -= 1;
  return { s: { ...s, players, scores, turn, darts, turnStartScore }, events: [] };
}

export const view = (s: State): View => s;

export const clampAim = (v: number): number => Math.max(-AIM_LIMIT, Math.min(AIM_LIMIT, v));
