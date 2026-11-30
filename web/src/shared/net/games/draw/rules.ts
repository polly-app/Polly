// Draw & guess (spec game-room-server): the drawer picks one of three words (15 s, else the
// first) and draws for 80 s while the others guess. Hints: the letter count from the start, a
// letter at half time and another at three quarters. A right guess scores 100 for the fastest
// down to 20 near the end, and the drawer 25 for each. A game is everyone drawing twice; people
// who come in during a round join at the next one. The word stays on the server: `view` gives it
// only to the drawer, and to everyone once the round is over.

import { makeRng } from "../rand";
import type { Seat, Step } from "../types";
import { isClose, isRight } from "./match";
import { WORDS } from "./words";

export const CHOOSE_MS = 15_000;
export const DRAW_MS = 80_000;
export const REVEAL_MS = 5_000;
export const DRAWS_EACH = 2;
export const CHOICES = 3;
export const GUESS_MAX = 60;
export const DRAWER_POINTS = 25;

/**
 * One stroke: colour 0..5 (-1 the eraser), size 0 or 1, flat x, y pairs in 0..1000. A long stroke
 * is sent in pieces (one per 100 ms batch); `j: 1` marks a piece that carries on the stroke before
 * it, so undo takes the whole stroke back (`undoStrokes`).
 */
export type Stroke = { c: number; w: 0 | 1; p: number[]; j?: 1 };

/** The strokes after one undo: the last stroke and every piece it was sent in. */
export function undoStrokes(strokes: readonly Stroke[]): Stroke[] {
  let i = strokes.length - 1;
  while (i > 0 && strokes[i].j) i--;
  return strokes.slice(0, Math.max(0, i));
}

export type Phase = "choosing" | "drawing" | "reveal" | "over";

export type State = {
  players: string[];
  names: Record<string, string>;
  scores: Record<string, number>;
  round: number;
  rounds: number;
  drawer: string;
  choices: string[] | null;
  word: string | null;
  phase: Phase;
  deadline: number;
  startedAt: number;
  revealed: number[];
  /** Id -> points this round, for those who guessed it. */
  got: Record<string, number>;
  used: string[];
  seed: number;
  /** How many times each player has drawn. */
  drawn: Record<string, number>;
  /** People who came in during a round; they join at the next one. */
  waiting: string[];
};

export type Action = { k: "pick"; i: number } | { k: "guess"; text: string } | { k: "strokes"; s: Stroke[] } | { k: "clear" } | { k: "undo" };

/** `to`: only these person ids hear it (the host strips it before sending). */
export type Event = (
  | { k: "guess"; who: string; name: string; text: string }
  | { k: "close" }
  | { k: "got"; who: string; name: string; points: number }
  | { k: "reveal"; word: string; points: Record<string, number> }
  | { k: "strokes"; s: Stroke[] }
  | { k: "clear" }
  | { k: "undo" }
  | { k: "over"; scores: Record<string, number> }
) & { to?: string[] };

export type View = {
  phase: Phase;
  drawer: string;
  round: number;
  rounds: number;
  players: string[];
  waiting: string[];
  scores: Record<string, number>;
  /** "_ _ a _ _", spaces between words shown as wider gaps. */
  blanks: string;
  /** Only to the drawer, or to everyone in reveal and over. */
  word: string | null;
  /** Only to the drawer while choosing. */
  choices: string[] | null;
  /** Ids who guessed it this round. */
  got: string[];
  deadline: number;
  /** In reveal and over: this round's points (guessers and drawer). */
  roundPoints: Record<string, number> | null;
};

export function guessPoints(elapsed: number): number {
  return Math.max(20, Math.round(100 - (80 * elapsed) / DRAW_MS));
}

function pickChoices(used: readonly string[], seed: number): { choices: string[]; seed: number } {
  const rng = makeRng(seed);
  let pool = WORDS.filter((w) => !used.includes(w));
  if (pool.length < CHOICES) pool = [...WORDS];
  const out: string[] = [];
  while (out.length < CHOICES) {
    const w = pool[rng.int(pool.length)];
    if (!out.includes(w)) out.push(w);
  }
  return { choices: out, seed: rng.seed() };
}

/** Starts the next round (or ends the game): newcomers join, the least-drawn player draws. */
function nextRound(s: State, now: number): { s: State; events: Event[] } {
  const players = [...s.players, ...s.waiting.filter((id) => !s.players.includes(id))];
  const drawn = { ...s.drawn };
  const scores = { ...s.scores };
  for (const id of players) {
    drawn[id] ??= 0;
    scores[id] ??= 0;
  }
  const base = { ...s, players, waiting: [], drawn, scores, rounds: players.length * DRAWS_EACH, got: {}, revealed: [], word: null };
  const next = players.find((id) => drawn[id] === Math.min(...players.map((p) => drawn[p])));
  // One player can play alone (they draw every round, against the clock).
  if (players.length < 1 || next === undefined || drawn[next] >= DRAWS_EACH) {
    const over: State = { ...base, phase: "over", choices: null, deadline: 0 };
    return { s: over, events: [{ k: "over", scores }] };
  }
  const { choices, seed } = pickChoices(s.used, s.seed);
  return {
    s: { ...base, round: s.round + 1, drawer: next, choices, used: [...s.used, ...choices], seed, phase: "choosing", deadline: now + CHOOSE_MS, startedAt: now },
    events: [{ k: "clear" }],
  };
}

export function init(seats: Seat[], _opts: unknown, seed: number, now: number): State {
  const people = seats.filter((x): x is Extract<Seat, { kind: "person" }> => x.kind === "person");
  const names: Record<string, string> = {};
  for (const p of people) names[p.id] = p.name;
  const blank: State = {
    players: people.map((p) => p.id),
    names,
    scores: {},
    round: 0,
    rounds: people.length * DRAWS_EACH,
    drawer: "",
    choices: null,
    word: null,
    phase: "choosing",
    deadline: 0,
    startedAt: now,
    revealed: [],
    got: {},
    used: [],
    seed,
    drawn: {},
    waiting: [],
  };
  return nextRound(blank, now).s;
}

function pick(s: State, i: number, now: number): State {
  const word = s.choices?.[i] ?? s.choices?.[0] ?? WORDS[0];
  return { ...s, word, choices: null, phase: "drawing", startedAt: now, deadline: now + DRAW_MS, revealed: [] };
}

/** Ends the round: the word for everyone, the round's points. */
function reveal(s: State, now: number): { s: State; events: Event[] } {
  const points: Record<string, number> = { ...s.got };
  const n = Object.keys(s.got).length;
  if (s.drawer && s.players.includes(s.drawer)) points[s.drawer] = (points[s.drawer] ?? 0) + n * DRAWER_POINTS;
  const drawn = s.drawer ? { ...s.drawn, [s.drawer]: (s.drawn[s.drawer] ?? 0) + 1 } : s.drawn;
  return { s: { ...s, phase: "reveal", choices: null, deadline: now + REVEAL_MS, drawn }, events: [{ k: "reveal", word: s.word ?? "", points }] };
}

const guessers = (s: State) => s.players.filter((id) => id !== s.drawer);

export function apply(s: State, by: string, a: Action, now: number): Step<State, Event> {
  if (!s.players.includes(by)) return null;
  switch (a.k) {
    case "pick":
      if (s.phase !== "choosing" || by !== s.drawer) return null;
      return { s: pick(s, a.i, now), events: [] };
    case "strokes":
      if (s.phase !== "drawing" || by !== s.drawer || a.s.length === 0) return null;
      return { s, events: [{ k: "strokes", s: a.s }] };
    case "clear":
    case "undo":
      if (s.phase !== "drawing" || by !== s.drawer) return null;
      return { s, events: [{ k: a.k }] };
    case "guess": {
      const text = a.text.trim().slice(0, GUESS_MAX);
      if (s.phase !== "drawing" || by === s.drawer || !text || !s.word) return null;
      const name = s.names[by] ?? "";
      if (s.got[by] !== undefined) {
        // After guessing it, lines go only to the drawer and the others who got it.
        return { s, events: [{ k: "guess", who: by, name, text, to: [s.drawer, ...Object.keys(s.got)] }] };
      }
      if (isRight(text, s.word)) {
        const points = guessPoints(now - s.startedAt);
        const got = { ...s.got, [by]: points };
        const scores = { ...s.scores, [by]: (s.scores[by] ?? 0) + points, [s.drawer]: (s.scores[s.drawer] ?? 0) + DRAWER_POINTS };
        let n: State = { ...s, got, scores };
        const events: Event[] = [{ k: "got", who: by, name, points }];
        if (guessers(n).every((id) => n.got[id] !== undefined)) {
          const r = reveal(n, now);
          n = r.s;
          events.push(...r.events);
        }
        return { s: n, events };
      }
      const events: Event[] = [{ k: "guess", who: by, name, text }];
      if (isClose(text, s.word)) events.push({ k: "close", to: [by] });
      return { s, events };
    }
  }
}

/** When the next hint is due while drawing, or null. */
function nextHintAt(s: State): number | null {
  if (s.phase !== "drawing" || !s.word) return null;
  const letters = [...s.word].filter((c) => c !== " ").length;
  const max = Math.min(2, Math.max(0, letters - 2));
  if (s.revealed.length >= max) return null;
  return s.startedAt + (s.revealed.length === 0 ? DRAW_MS / 2 : (DRAW_MS * 3) / 4);
}

export function nextDeadline(s: State): number | null {
  if (s.phase === "over") return null;
  const hint = nextHintAt(s);
  return hint !== null ? Math.min(hint, s.deadline) : s.deadline;
}

/** Runs whatever is due: an auto pick, a hint, the end of drawing, the next round. */
export function tick(s: State, now: number): Step<State, Event> {
  if (s.phase === "over") return null;
  const hint = nextHintAt(s);
  if (hint !== null && now >= hint && now < s.deadline) {
    const rng = makeRng(s.seed);
    const free = [...(s.word ?? "")].map((c, i) => (c !== " " && !s.revealed.includes(i) ? i : -1)).filter((i) => i >= 0);
    const at = free[rng.int(free.length)];
    return { s: { ...s, revealed: [...s.revealed, at], seed: rng.seed() }, events: [] };
  }
  if (now < s.deadline) return null;
  if (s.phase === "choosing") return { s: pick(s, 0, now), events: [] };
  if (s.phase === "drawing") return reveal(s, now);
  return nextRound(s, now);
}

/** Someone came into the corner mid-game: they join at the next round. */
export function addPlayer(s: State, id: string, name: string): State {
  if (s.phase === "over" || s.players.includes(id) || s.waiting.includes(id)) return s;
  return { ...s, waiting: [...s.waiting, id], names: { ...s.names, [id]: name } };
}

/** Someone walked out: gone from the game; the round ends if they drew; with nobody left, the game ends. */
export function removePlayer(s: State, id: string, now: number): { s: State; events: Event[] } {
  if (!s.players.includes(id) && !s.waiting.includes(id)) return { s, events: [] };
  let n: State = { ...s, players: s.players.filter((p) => p !== id), waiting: s.waiting.filter((p) => p !== id) };
  const events: Event[] = [];
  if (n.phase === "over") return { s: n, events };
  if (n.players.length + n.waiting.length < 1) {
    n = { ...n, phase: "over", choices: null, deadline: 0 };
    return { s: n, events: [{ k: "over", scores: n.scores }] };
  }
  const live = n.phase === "choosing" || n.phase === "drawing";
  const allGot = guessers(n).every((g) => n.got[g] !== undefined);
  if (live && (id === s.drawer || n.players.length < 2 || (n.phase === "drawing" && allGot))) {
    if (n.phase === "choosing") {
      const r = nextRound({ ...n, drawer: "" }, now);
      return { s: r.s, events: r.events };
    }
    const r = reveal(n, now);
    return { s: r.s, events: r.events };
  }
  return { s: n, events };
}

export function blanksOf(word: string, revealed: readonly number[]): string {
  return [...word].map((c, i) => (c === " " ? " " : revealed.includes(i) ? c : "_")).join(" ");
}

/** What one person sees; `forId` null is a spectator. The word never reaches a guesser early. */
export function view(s: State, forId: string | null): View {
  const open = s.phase === "reveal" || s.phase === "over";
  const mine = forId !== null && forId === s.drawer;
  let roundPoints: Record<string, number> | null = null;
  if (s.phase === "reveal") {
    roundPoints = { ...s.got };
    if (s.drawer) roundPoints[s.drawer] = (roundPoints[s.drawer] ?? 0) + Object.keys(s.got).length * DRAWER_POINTS;
  }
  return {
    phase: s.phase,
    drawer: s.drawer,
    round: s.round,
    rounds: s.rounds,
    players: s.players,
    waiting: s.waiting,
    scores: s.scores,
    blanks: s.word ? blanksOf(s.word, open ? [...s.word].map((_, i) => i) : s.revealed) : "",
    word: open || mine ? s.word : null,
    choices: mine && s.phase === "choosing" ? s.choices : null,
    got: Object.keys(s.got),
    deadline: s.deadline,
    roundPoints,
  };
}

/** The top score and who has it. */
export function leader(s: State): { id: string; n: number } | null {
  let best: { id: string; n: number } | null = null;
  for (const [id, n] of Object.entries(s.scores)) if (!best || n > best.n) best = { id, n };
  return best;
}
