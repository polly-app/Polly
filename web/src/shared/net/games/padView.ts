// What a phone pad shows (spec game-room-play): the game its owner is in (playing first, then a
// lobby, then a finished game), two lines in words, and the detail the pad draws its game from.
// One function for both hosts: the office room (server/src/games.ts) and the page's own host for a
// solo office (web/src/office/games/localHost.ts). Pure.

import { kindOf, type PadDetail, type PadView, STATIONS, type Station, type StationOpts, type StationView } from "../gameRoom";
import * as bowling from "./bowling/rules";
import { sheet } from "./bowling/score";
import * as darts from "./darts/rules";
import * as draw from "./draw/rules";
import { type Seat, seatOwner } from "./types";

export type PadStation = { phase: StationView["phase"]; seats: Seat[]; opts: StationOpts; state: unknown };

const ORDER: StationView["phase"][] = ["playing", "lobby", "over"];

/** The station a person's pad follows, or null. */
export function padStation(owner: string, get: (st: Station) => PadStation | undefined): Station | null {
  for (const ph of ORDER) {
    const st = STATIONS.find((x) => {
      const l = get(x);
      return l && l.phase === ph && l.seats.some((s) => seatOwner(s) === owner);
    });
    if (st) return st;
  }
  return null;
}

/**
 * The pad's view for `owner`. Senders compare it with the last one sent and add `at` (their clock,
 * for draw & guess deadlines) only when sending, so an unchanged view is not sent again.
 */
export function padViewFor(owner: string, get: (st: Station) => PadStation | undefined, ownerHere: boolean): PadView {
  const idle: PadView = { t: "pad-view", mode: "idle", line: "Join a game in the Game Room", myTurn: false, ownerHere };
  const st = padStation(owner, get);
  if (!st) return idle;
  const l = get(st)!;
  const kind = kindOf(st);
  if (kind === "chess") return { ...idle, line: `Chess: ${l.seats[0]?.name ?? "?"} vs ${l.seats[1]?.name ?? "?"}`, sub: "Chess is played on the Mac" };
  const seat = l.seats.findIndex((x) => x.kind === "person" && x.id === owner);
  const phase = l.phase === "lobby" || l.phase === "playing" || l.phase === "over" ? l.phase : undefined;
  const waiting = l.phase === "lobby" ? `Waiting for the game to start (${l.seats.length} in)` : undefined;

  if (kind === "darts") {
    const s = l.state as darts.State | null;
    const players = l.seats.map((x, i) => ({ name: x.name, left: s?.scores[i] ?? darts.START_SCORE }));
    const line = s ? players.map((p) => `${p.name} ${p.left}`).join("  ·  ") : "Darts 301";
    const myTurn = l.phase === "playing" && !!s && s.turn === seat && s.winner === null;
    const sub =
      waiting ??
      (s && s.winner !== null
        ? `${s.winner === seat ? "You win" : `${l.seats[s.winner]?.name ?? "Someone"} wins`}`
        : myTurn
          ? `Your throw, dart ${(s?.darts.length ?? 0) + 1} of 3`
          : `${l.seats[s?.turn ?? 0]?.name ?? "Someone"} is throwing`);
    const prev = !!s && !s.darts.length && !!s.prev;
    const shown = s ? (s.darts.length ? s.darts : (s.prev?.darts ?? [])) : [];
    const d: PadDetail = {
      k: "darts",
      me: seat,
      turn: s?.turn ?? 0,
      players,
      darts: shown.map((x) => ({ at: x.at, label: x.label })),
      prev,
      prevSeat: s?.prev?.seat ?? 0,
      bust: prev ? !!s?.prev?.bust : !!s?.bust && (s?.darts.length ?? 0) > 0,
      winner: s?.winner ?? null,
    };
    return { t: "pad-view", mode: "darts", line, myTurn, ownerHere, sub, d, phase };
  }

  if (kind === "bowling") {
    const s = l.state as bowling.State | null;
    const frames = s?.frames ?? (l.opts.frames === 5 ? 5 : 10);
    const totals = s ? bowling.totals(s) : l.seats.map(() => 0);
    const total = seat >= 0 ? (totals[seat] ?? 0) : 0;
    const line = s ? `Frame ${s.frame + 1} of ${s.frames}  ·  Score ${total}` : `Bowling, ${frames} frames`;
    const myTurn = l.phase === "playing" && !!s && s.turn === seat && !s.done;
    const sub = waiting ?? (s?.done ? `Final score ${total}` : myTurn ? `Your turn, ball ${s?.ball ?? 1}` : `${l.seats[s?.turn ?? 0]?.name ?? "Someone"} is bowling`);
    const mine = seat >= 0 && s ? sheet(s.rolls[seat] ?? [], s.frames) : { marks: [], totals: [] };
    const d: PadDetail = {
      k: "bowling",
      standing: s?.standing ?? 0x3ff,
      frame: s?.frame ?? 0,
      frames,
      ball: s?.ball ?? 1,
      me: seat,
      turn: s?.turn ?? 0,
      players: l.seats.map((x, i) => ({ name: x.name, total: totals[i] ?? 0 })),
      marks: mine.marks,
      totals: mine.totals,
      done: !!s?.done,
    };
    return { t: "pad-view", mode: "bowling", line, myTurn, ownerHere, sub, d, phase };
  }

  const s = l.state as draw.State | null;
  if (!s) return { t: "pad-view", mode: "draw", line: "Draw & guess", myTurn: false, ownerHere, sub: waiting, phase };
  const v = draw.view(s, owner);
  const mine = v.drawer === owner;
  const myTurn = l.phase === "playing" && mine && v.phase === "drawing";
  const line = `Round ${v.round} of ${v.rounds}  ·  ${v.scores[owner] ?? 0} points`;
  const drawerName = s.names[v.drawer] ?? "Someone";
  const sub =
    v.phase === "over"
      ? "Game over"
      : mine && v.phase === "choosing"
        ? "Pick a word to draw"
        : myTurn
          ? `Draw: ${v.word ?? ""}`
          : v.phase === "reveal"
            ? `The word was ${v.word ?? ""}`
            : v.phase === "choosing"
              ? `${drawerName} is picking a word`
              : `${drawerName} is drawing`;
  const top = Object.entries(v.scores)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id, n]) => ({ name: s.names[id] ?? "Someone", n }));
  const d: PadDetail = {
    k: "draw",
    phase: v.phase,
    drawer: mine,
    drawerName,
    word: v.word,
    blanks: v.blanks,
    choices: mine ? v.choices : null,
    deadline: v.deadline,
    round: v.round,
    rounds: v.rounds,
    score: v.scores[owner] ?? 0,
    got: v.got.includes(owner),
    top,
  };
  return { t: "pad-view", mode: "draw", line, myTurn, ownerHere, sub, d, phase };
}

/**
 * Whether a game event goes to a pad. Draw & guess events honour `to`; its strokes, clears and
 * undos go too, so a guesser sees the drawing on the phone.
 */
export function padWantsEvent(st: Station, ev: { k: string; to?: string[] }, owner: string): boolean {
  if (st === "chess1" || st === "chess2") return false;
  if (st === "draw" && ev.to && !ev.to.includes(owner)) return false;
  return true;
}
