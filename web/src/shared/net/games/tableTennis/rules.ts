// Table tennis rules as a pure reducer over what happens to the ball: the serve being struck, hits,
// bounces, net touches and the ball going out. Each returns the new rules and, when the rally is
// decided, an outcome: a point (with the reason, from the loser's side) or a let.
//
// - Games to 11, won by 2. Serve changes every 2 points, and every point from 10-10.
// - A serve bounces once on the server's side, then on the receiver's. A serve that touches the
//   net and then lands on the receiver's side is a let (served again).
// - In a rally, the ball must bounce once on the receiver's side before they return it. A bounce
//   on the hitter's own side, a second bounce, or going out loses the point.
// - The paddles stand behind the end lines, so a receiver touching a ball that has not bounced on
//   their side is touching a ball that was already long: the point goes to the receiver.

import { POINTS_TO_WIN, WIN_BY } from "./constants";
import type { PointReason, Rules, Seat } from "./types";

export type Outcome = { k: "point"; winner: Seat; reason: PointReason } | { k: "let" };
export type RulesStep = { r: Rules; outcome: Outcome | null };

const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
const point = (r: Rules, winner: Seat, reason: PointReason): RulesStep => ({ r, outcome: { k: "point", winner, reason } });
const same = (r: Rules): RulesStep => ({ r, outcome: null });

/** Who serves at a score: alternate every 2 points, then every point once both reach 10. */
export function serverFor(score: readonly [number, number], firstServer: Seat): Seat {
  const played = score[0] + score[1];
  const deuce = POINTS_TO_WIN - 1;
  const turns = score[0] >= deuce && score[1] >= deuce ? deuce + (played - 2 * deuce) : Math.floor(played / 2);
  return ((firstServer + turns) % 2) as Seat;
}

/** The winner at a score, or null while the game goes on. */
export function winnerOf(score: readonly [number, number]): Seat | null {
  for (const s of [0, 1] as const) if (score[s] >= POINTS_TO_WIN && score[s] - score[other(s)] >= WIN_BY) return s;
  return null;
}

/** Rally fields reset for the next serve. */
function fresh(r: Rules): Rules {
  return { ...r, lastHitter: null, serving: false, bounces: [0, 0], netOnServe: false };
}

export function initRules(firstServer: Seat): Rules {
  return fresh({ score: [0, 0], firstServer, server: firstServer, lastHitter: null, serving: false, bounces: [0, 0], netOnServe: false, winner: null });
}

/** Scores a point: the new score, the next server, the winner if the game is decided. */
export function award(r: Rules, winner: Seat): Rules {
  const score: [number, number] = [r.score[0], r.score[1]];
  score[winner]++;
  return fresh({ ...r, score, server: serverFor(score, r.firstServer), winner: winnerOf(score) });
}

/** Rally fields reset after a let: same server, same score. */
export const replayServe = (r: Rules): Rules => fresh(r);

/** A paddle meets the ball. The server's first touch strikes the serve. */
export function onHit(r: Rules, seat: Seat): RulesStep {
  if (r.winner !== null) return same(r);
  if (r.lastHitter === null) {
    // Only the server may strike the toss; the claim check refuses anyone else first.
    if (seat !== r.server) return same(r);
    return same({ ...r, lastHitter: seat, serving: true, bounces: [0, 0], netOnServe: false });
  }
  if (seat === r.lastHitter) return point(r, other(seat), "double-hit");
  // The receiver: fine only once the ball has bounced on their side.
  if (r.bounces[seat] === 0) return point(r, seat, "long");
  return same({ ...r, lastHitter: seat, serving: false, bounces: [0, 0], netOnServe: false });
}

/** The ball bounces on the table on `side`. */
export function onBounce(r: Rules, side: Seat): RulesStep {
  const h = r.lastHitter;
  if (h === null || r.winner !== null) return same(r);
  const o = other(h);
  const bounces: [number, number] = [r.bounces[0], r.bounces[1]];
  if (r.serving) {
    if (side === h) {
      if (bounces[h] > 0 || bounces[o] > 0) return point(r, o, "fault");
      bounces[h] = 1;
      return same({ ...r, bounces });
    }
    if (bounces[h] === 0) return point(r, o, "fault");
    if (bounces[o] > 0) return point(r, h, "double-bounce");
    if (r.netOnServe) return { r: { ...r, bounces: [bounces[0], 1] as [number, number] }, outcome: { k: "let" } };
    bounces[o] = 1;
    return same({ ...r, bounces });
  }
  if (side === h) return point(r, o, "own-side");
  if (bounces[o] > 0) return point(r, h, "double-bounce");
  bounces[o] = 1;
  return same({ ...r, bounces });
}

/** The ball touches the net. Only a serve on its way to the receiver cares (a let if it lands). */
export function onNet(r: Rules): RulesStep {
  const h = r.lastHitter;
  if (h === null || !r.serving || r.bounces[other(h)] > 0) return same(r);
  return same({ ...r, netOnServe: true });
}

/** The ball goes out of play (below the table top off the table, or far away). */
export function onOut(r: Rules): RulesStep {
  if (r.winner !== null) return same(r);
  const h = r.lastHitter;
  if (h === null) return point(r, other(r.server), "missed-serve");
  const o = other(h);
  if (r.bounces[o] > 0) return point(r, h, "missed");
  return point(r, o, r.netOnServe ? "net" : "out");
}
