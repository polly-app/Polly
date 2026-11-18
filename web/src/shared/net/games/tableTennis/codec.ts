// Wire encoding of a table tennis state: compact JSON arrays, positions and speeds rounded to the
// millimetre, normals to 1e-3. About 200 bytes. `decode` checks everything and returns null for
// anything malformed, so a client never draws a broken state.

import { isFiniteVec, normalize, type Vec3 } from "../vec";
import type { Ball, Paddle, Phase, Rules, Seat, TTState } from "./types";

const PHASES: readonly Phase[] = ["hold", "toss", "rally", "dead", "over"];

const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const v3 = (v: Vec3): number[] => [r3(v[0]), r3(v[1]), r3(v[2])];

/** The encoded form (exported for tests and the client's types). */
export type EncodedState = {
  t: number;
  sd: number;
  ph: number;
  pa: number;
  sv: number;
  /** ball: p, v, live */
  b: number[];
  /** paddles: p, n, v, at */
  pd: number[][];
  /** rules: score0, score1, firstServer, server, lastHitter (-1), serving, bounces0, bounces1, netOnServe, winner (-1) */
  r: number[];
};

export function encode(s: TTState): EncodedState {
  const r = s.rules;
  return {
    t: s.tick,
    sd: s.seed,
    ph: PHASES.indexOf(s.phase),
    pa: s.phaseAt,
    sv: s.serves,
    b: [...v3(s.ball.p), ...v3(s.ball.v), s.ball.live ? 1 : 0],
    pd: s.paddles.map((p) => [...v3(p.p), ...v3(p.n), ...v3(p.v), p.at]),
    r: [r.score[0], r.score[1], r.firstServer, r.server, r.lastHitter ?? -1, r.serving ? 1 : 0, r.bounces[0], r.bounces[1], r.netOnServe ? 1 : 0, r.winner ?? -1],
  };
}

const isInt = (x: unknown, lo: number, hi: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= lo && x <= hi;
const isNums = (x: unknown, n: number): x is number[] => Array.isArray(x) && x.length === n && x.every((c) => typeof c === "number" && Number.isFinite(c));
const seat = (x: number): Seat | null => (x === 0 || x === 1 ? x : null);
const vec = (a: number[], i: number): Vec3 => [a[i], a[i + 1], a[i + 2]];
const MAX_TICK = 2 ** 31;

export function decode(x: unknown): TTState | null {
  if (typeof x !== "object" || x === null) return null;
  const e = x as Partial<EncodedState>;
  if (!isInt(e.t, 0, MAX_TICK) || !isInt(e.sd, -MAX_TICK, 2 ** 32) || !isInt(e.ph, 0, PHASES.length - 1)) return null;
  if (!isInt(e.pa, 0, MAX_TICK) || !isInt(e.sv, 0, MAX_TICK)) return null;
  if (!isNums(e.b, 7) || (e.b[6] !== 0 && e.b[6] !== 1)) return null;
  if (!Array.isArray(e.pd) || e.pd.length !== 2 || !e.pd.every((p) => isNums(p, 10) && isInt(p[9], -1, MAX_TICK))) return null;
  if (!isNums(e.r, 10)) return null;
  const [s0, s1, fs, sv, lh, serving, b0, b1, net, win] = e.r;
  const firstServer = seat(fs);
  const server = seat(sv);
  if (!isInt(s0, 0, 999) || !isInt(s1, 0, 999) || firstServer === null || server === null) return null;
  if (lh !== -1 && seat(lh) === null) return null;
  if (win !== -1 && seat(win) === null) return null;
  if ((serving !== 0 && serving !== 1) || (net !== 0 && net !== 1) || !isInt(b0, 0, 99) || !isInt(b1, 0, 99)) return null;

  const ball: Ball = { p: vec(e.b, 0), v: vec(e.b, 3), live: e.b[6] === 1 };
  const paddles = e.pd.map(
    (p): Paddle => ({ p: vec(p, 0), n: normalize(vec(p, 3)), v: vec(p, 6), at: p[9] }),
  ) as [Paddle, Paddle];
  if (!paddles.every((p) => isFiniteVec(p.n))) return null;
  const rules: Rules = {
    score: [s0, s1],
    firstServer,
    server,
    lastHitter: lh === -1 ? null : (lh as Seat),
    serving: serving === 1,
    bounces: [b0, b1],
    netOnServe: net === 1,
    winner: win === -1 ? null : (win as Seat),
  };
  return { tick: e.t, seed: e.sd, phase: PHASES[e.ph], phaseAt: e.pa, serves: e.sv, ball, paddles, rules };
}
