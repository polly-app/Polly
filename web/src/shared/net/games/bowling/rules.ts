// Bowling (spec game-room-server): 2 to 6 players in turn, 10 frames (or a 5-frame quick game),
// standard ten-pin scoring. The server runs each roll with the state's seed and sends the input,
// seed and result once; clients replay the same roll with `simulate`.

import { makeRng } from "../rand";
import type { Seat, SeatIndex, Step } from "../types";
import { FULL_RACK, PIN_SPOTS, LANE } from "./lane";
import { countPins, type RollInput, cleanInput, simulate } from "./sim";
import { framesOf, sheet } from "./score";

export type Callout = "Strike" | "Spare" | "Split" | "Gutter" | null;

export type State = {
  frames: 5 | 10;
  players: number;
  rolls: number[][];
  turn: number;
  ball: 1 | 2 | 3;
  /** Pins standing for the next ball (10-bit mask). */
  standing: number;
  seed: number;
  done: boolean;
  /** The current turn's frame, 0-based. */
  frame: number;
  /** Set when the game ended early because players left. */
  winner?: number | null;
};

export type Action = { k: "throw"; input: RollInput };

export type Event =
  | {
      k: "roll";
      seat: SeatIndex;
      input: RollInput;
      seed: number;
      standingBefore: number;
      downMask: number;
      standingAfter: number;
      callout: Callout;
      /** What the next ball faces. */
      reset: "full" | "standing";
      next: SeatIndex;
      frame: number;
      ball: 1 | 2 | 3;
    }
  | { k: "over"; scores: number[] };

export type Opts = { frames?: 5 | 10 };
export type View = State & { totals: number[] };

export function init(seats: Seat[], opts: Opts, seed: number): State {
  const n = Math.max(1, Math.min(6, seats.length));
  return { frames: opts.frames === 5 ? 5 : 10, players: n, rolls: Array.from({ length: n }, () => []), turn: 0, ball: 1, standing: FULL_RACK, seed, done: false, frame: 0 };
}

const NEIGHBOUR = LANE.pinSpacing * 1.01;

/** A split: the head pin is down and what stands falls into two or more groups with gaps between. */
export function isSplit(standing: number): boolean {
  if (standing & 1 || countPins(standing) < 2) return false;
  const left = PIN_SPOTS.map((_, i) => i).filter((i) => standing & (1 << i));
  const seen = new Set<number>([left[0]]);
  const todo = [left[0]];
  while (todo.length) {
    const a = todo.pop()!;
    for (const b of left) {
      if (seen.has(b)) continue;
      const dx = PIN_SPOTS[a][0] - PIN_SPOTS[b][0];
      const dy = PIN_SPOTS[a][1] - PIN_SPOTS[b][1];
      if (dx * dx + dy * dy <= NEIGHBOUR * NEIGHBOUR) {
        seen.add(b);
        todo.push(b);
      }
    }
  }
  return seen.size < left.length;
}

export function apply(s: State, by: SeatIndex, a: Action): Step<State, Event> {
  if (s.done || by !== s.turn) return null;
  const input = cleanInput(a.input);
  const seed = s.seed;
  const r = simulate(input, s.standing, seed);
  const down = countPins(r.downMask);
  const rolls = s.rolls.map((x, i) => (i === by ? [...x, down] : x));
  const mine = rolls[by];
  const last = s.frame === s.frames - 1;
  const fresh = s.standing === FULL_RACK;

  let callout: Callout = null;
  if (r.gutter && down === 0) callout = "Gutter";
  else if (fresh && r.standingAfter === 0) callout = "Strike";
  else if (!fresh && r.standingAfter === 0) callout = "Spare";
  else if (fresh && isSplit(r.standingAfter)) callout = "Split";

  let ball = s.ball;
  let standing = s.standing;
  let turn = s.turn;
  let frame = s.frame;
  let playerDone = false;
  if (!last) {
    if (s.ball === 1 && r.standingAfter !== 0) {
      ball = 2;
      standing = r.standingAfter;
    } else playerDone = true;
  } else {
    const fr = framesOf(mine, s.frames)[s.frames - 1] ?? [];
    if (s.ball === 3) playerDone = true;
    else if (s.ball === 2) {
      const bonus = fr[0] === 10 || fr[0] + fr[1] === 10;
      if (bonus) {
        ball = 3;
        standing = r.standingAfter === 0 ? FULL_RACK : r.standingAfter;
      } else playerDone = true;
    } else {
      ball = 2;
      standing = r.standingAfter === 0 ? FULL_RACK : r.standingAfter;
    }
  }
  let done = false;
  // A fresh rack: the next player, or a cleared deck in the last frame.
  let rack = last && r.standingAfter === 0;
  if (playerDone) {
    rack = true;
    ball = 1;
    standing = FULL_RACK;
    turn = (s.turn + 1) % s.players;
    if (turn === 0) frame += 1;
    if (frame >= s.frames) {
      done = true;
      frame = s.frames - 1;
    }
  }
  const next = makeRng(seed);
  next.next();
  const n: State = { ...s, rolls, ball, standing, turn, frame, done, seed: next.seed() };
  const events: Event[] = [
    { k: "roll", seat: by, input, seed, standingBefore: s.standing, downMask: r.downMask, standingAfter: r.standingAfter, callout, reset: rack ? "full" : "standing", next: turn, frame: s.frame, ball: s.ball },
  ];
  if (done) events.push({ k: "over", scores: totals(n) });
  return { s: n, events };
}

/** Each player's score so far. */
export const totals = (s: State): number[] => s.rolls.map((r) => sheet(r, s.frames).total);

/** A player left: they are taken out; with one left the game ends with that one the winner. */
export function drop(s: State, seat: SeatIndex): { s: State; events: Event[] } {
  if (s.done || seat < 0 || seat >= s.players) return { s, events: [] };
  const rolls = s.rolls.filter((_, i) => i !== seat);
  const players = s.players - 1;
  if (players <= 1) {
    const n: State = { ...s, rolls, players, turn: 0, done: true, winner: players === 1 ? 0 : null };
    return { s: n, events: [{ k: "over", scores: totals(n) }] };
  }
  let { turn, ball, standing, frame } = s;
  if (seat === s.turn) {
    // The next player starts their frame fresh.
    ball = 1;
    standing = FULL_RACK;
    if (seat >= players) {
      turn = 0;
      frame += 1;
    } else turn = seat;
  } else if (seat < s.turn) turn -= 1;
  const done = frame >= s.frames;
  const n: State = { ...s, rolls, players, turn, ball, standing, frame: done ? s.frames - 1 : frame, done };
  return { s: n, events: done ? [{ k: "over", scores: totals(n) }] : [] };
}

export const view = (s: State): View => ({ ...s, totals: totals(s) });
