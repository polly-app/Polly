// Hits: the ball leaving a paddle, and the server's check of a hit a client claims.
//
// The ball leaves the paddle by reflection in the paddle's frame (restitution along the face
// normal, some loss along the face) plus the paddle's own velocity, so a faster swing hits harder
// and the face angle sets the direction. Aim help then rescues a forward shot that would miss:
// it moves it to the nearest arc that lands on the right half (the server's own half first on a
// serve), keeping the player's side, depth and speed where it can. Shots that land are untouched.

import type { ClaimContext, ClaimResult, StateHistory } from "../kit";
import { clamp, dist, dot, len, lerp, type Vec3 } from "../vec";
import {
  AIM_HELP,
  BALL_MAX_SPEED,
  BALL_R,
  CLAIM_MAX_AGE_MS,
  CLAIM_MAX_AHEAD,
  DT,
  facing,
  GRAVITY,
  INPUT_GAP_S,
  PADDLE_E,
  PADDLE_KEEP,
  PADDLE_MAX_SPEED,
  PADDLE_R,
  REACH_TOL,
  TABLE_HALF_L,
  TABLE_HALF_W,
  TICK_HZ,
} from "./constants";
import { settle } from "./match";
import { inBox } from "./paddleMap";
import { stepBall, TABLE_TOP } from "./physics";
import { onHit } from "./rules";
import type { HitClaim, PaddlePose, Seat, TTEvent, TTState } from "./types";

/** The ball's velocity off a paddle with unit normal `n` moving at `pv`, before aim help. */
export function reflect(ball: Vec3, n: Vec3, pv: Vec3): Vec3 {
  const vr: Vec3 = [ball[0] - pv[0], ball[1] - pv[1], ball[2] - pv[2]];
  // Use the side of the face the ball comes at.
  const side = dot(vr, n) > 0 ? -1 : 1;
  const nn: Vec3 = [n[0] * side, n[1] * side, n[2] * side];
  const vn = dot(vr, nn);
  const t: Vec3 = [vr[0] - vn * nn[0], vr[1] - vn * nn[1], vr[2] - vn * nn[2]];
  const out: Vec3 = [
    t[0] * PADDLE_KEEP - vn * PADDLE_E * nn[0] + pv[0],
    t[1] * PADDLE_KEEP - vn * PADDLE_E * nn[1] + pv[1],
    t[2] * PADDLE_KEEP - vn * PADDLE_E * nn[2] + pv[2],
  ];
  const s = len(out);
  return s > BALL_MAX_SPEED ? [out[0] * (BALL_MAX_SPEED / s), out[1] * (BALL_MAX_SPEED / s), out[2] * (BALL_MAX_SPEED / s)] : out;
}

/** Where a live ball from `p` with velocity `v` first touches the table, or null (net, out). */
export function landing(p: Vec3, v: Vec3, maxTicks = 180): Vec3 | null {
  let ball = { p, v, live: true };
  for (let i = 0; i < maxTicks; i++) {
    const r = stepBall(ball, DT);
    for (const e of r.events) if (e.k !== "bounce") return null;
    if (r.events.length) return r.ball.p;
    ball = r.ball;
  }
  return null;
}

/** Bisection steps for the aimed arc's vertical speed, and its range. */
const AIM_STEPS = 22;
const AIM_VY: readonly [number, number] = [-8, 10];

/**
 * How far along the line from `p` toward its heading a ball with velocity `v` first bounces:
 * -Infinity when it falls short (into the net, or out before the target), +Infinity when it
 * goes out past it.
 */
function reachAlong(p: Vec3, v: Vec3, ux: number, uz: number, D: number, maxTicks = 180): number {
  let ball = { p, v, live: true };
  for (let i = 0; i < maxTicks; i++) {
    const r = stepBall(ball, DT);
    const along = (r.ball.p[0] - p[0]) * ux + (r.ball.p[2] - p[2]) * uz;
    for (const e of r.events) {
      if (e.k === "bounce") return along;
      if (e.k === "net") return -Infinity;
      return along > D ? Infinity : -Infinity;
    }
    ball = r.ball;
  }
  return -Infinity;
}

/**
 * The velocity with horizontal speed `h` whose first bounce (with drag, through the real step)
 * lands at (tx, tz), or the nearest it can get. Drag and gravity leave the horizontal heading
 * alone, so only the vertical speed is searched, by bisection: a higher launch flies further.
 */
export function aimedArc(p: Vec3, tx: number, tz: number, h: number): Vec3 {
  const dx = tx - p[0];
  const dz = tz - p[2];
  const D = Math.sqrt(dx * dx + dz * dz);
  if (D < 1e-6) return [0, 0, 0];
  const ux = dx / D;
  const uz = dz / D;
  const vel = (vy: number): Vec3 => [ux * h, vy, uz * h];
  let [lo, hi] = AIM_VY;
  if (reachAlong(p, vel(hi), ux, uz, D) < D) return vel(hi); // cannot reach: the longest try
  if (reachAlong(p, vel(lo), ux, uz, D) > D) return vel(lo);
  for (let i = 0; i < AIM_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if (reachAlong(p, vel(mid), ux, uz, D) < D) lo = mid;
    else hi = mid;
  }
  // `hi` is the lowest launch found that reaches the target, so it clears the net.
  return vel(hi);
}

/** Where a serve's first bounce is aimed, measured from the net toward the server, and the
 * depths tried after the player's own when no speed works there (a low serve needs a short one). */
const SERVE_DEPTH = [0.3, 0.95] as const;
const SERVE_DEPTH_TRIES = [0.5, 0.35, 0.7];
/** A serve's horizontal speed range: a faster one cannot bounce on both halves. */
const SERVE_SPEED = [1.2, 4.5] as const;
/** A rally shot's landing depth (from the net) and horizontal speed ranges. */
const RALLY_DEPTH = [0.35, TABLE_HALF_L - 0.2] as const;
const RALLY_SPEED = [3, 16] as const;
/** Speeds tried, as shares of the wanted speed (nearest first), until an arc lands right. */
const SPEED_TRIES = [1, 0.8, 1.25, 0.62, 1.6, 0.48, 2, 0.36, 2.6];

/** True when a ball leaving `seat`'s paddle bounces where it should: a serve on both halves in
 * turn, a rally shot on the far half. */
export function landsRight(p: Vec3, v: Vec3, seat: Seat, serve: boolean): boolean {
  const f = facing(seat);
  const first = landing(p, v);
  if (!first || Math.abs(first[2]) > TABLE_HALF_W) return false;
  if (!serve) return first[0] * f > 0;
  if (first[0] * f >= 0) return false;
  // After the bounce on the server's own half it must land on the far half.
  const after = landingAfterBounce(p, v);
  return after !== null && after[0] * f > 0 && Math.abs(after[2]) <= TABLE_HALF_W;
}

/** The second table contact of a live ball, or null. */
function landingAfterBounce(p: Vec3, v: Vec3, maxTicks = 240): Vec3 | null {
  let ball = { p, v, live: true };
  let bounces = 0;
  for (let i = 0; i < maxTicks; i++) {
    const r = stepBall(ball, DT);
    for (const e of r.events) {
      if (e.k === "out") return null;
      if (e.k === "bounce" && ++bounces === 2) return r.ball.p;
    }
    ball = r.ball;
  }
  return null;
}

/**
 * Aim help for a ball leaving `seat`'s paddle at `p` with raw velocity `v`. A swing toward the
 * opponent that would miss is blended (by `aim`) toward an arc onto the right half at the depth
 * and side the raw shot was heading for (on a serve, onto the server's own half first, at serve
 * speed). Shots that already land, and swings away from the opponent, are left alone.
 */
export function aimHelp(p: Vec3, v: Vec3, seat: Seat, serve: boolean, aim = AIM_HELP): Vec3 {
  const f = facing(seat);
  if (aim <= 0 || v[0] * f <= 0 || landsRight(p, v, seat, serve)) return v;
  const h = Math.sqrt(v[0] * v[0] + v[2] * v[2]);
  // Where the raw shot would come down, drag-free.
  const disc = v[1] * v[1] + 2 * GRAVITY * Math.max(0, p[1] - TABLE_TOP);
  const t = (v[1] + Math.sqrt(disc)) / GRAVITY;
  const rawX = p[0] + v[0] * t;
  const rawZ = p[2] + v[2] * t;
  const [depth, speeds] = serve ? [SERVE_DEPTH, SERVE_SPEED] : [RALLY_DEPTH, RALLY_SPEED];
  // The landing the raw shot was heading for, pulled onto the right half (own half on a serve).
  const side = serve ? -f : f;
  const tx = side * clamp(side * rawX, depth[0], depth[1]);
  const tz = serve
    ? clamp(p[2] + (v[2] / v[0]) * (tx - p[0]), -TABLE_HALF_W * 0.6, TABLE_HALF_W * 0.6)
    : clamp(rawZ, -TABLE_HALF_W * 0.75, TABLE_HALF_W * 0.75);
  const want = clamp(h, speeds[0], speeds[1]);
  // The arc nearest the wanted speed toward that spot that lands right (a serve also has to
  // bounce on the far half; it may try other depths).
  const xs = serve ? [tx, ...SERVE_DEPTH_TRIES.map((d) => side * d)] : [tx];
  let ideal: Vec3 | null = null;
  search: for (const x of xs) {
    for (const k of SPEED_TRIES) {
      const arc = aimedArc(p, x, tz, clamp(want * k, speeds[0], speeds[1]));
      ideal ??= arc;
      if (landsRight(p, arc, seat, serve)) {
        ideal = arc;
        break search;
      }
    }
  }
  return lerp(v, ideal ?? v, clamp(aim, 0, 1));
}

/**
 * Applies a hit by `seat` with paddle `pose` moving at `vel` to a state in toss or rally: the new
 * ball velocity, the hitter's paddle, the rules. Returns the new state and its events (the hit,
 * and a point if the hit itself loses it: a double hit, or touching a long ball).
 */
export function applyHit(
  s: TTState,
  seat: Seat,
  pose: { p: Vec3; n: Vec3 },
  vel: Vec3,
  aim = AIM_HELP,
): { s: TTState; events: TTEvent[] } {
  const events: TTEvent[] = [{ k: "hit", seat }];
  const serve = s.phase === "toss";
  const v = aimHelp(s.ball.p, reflect(s.ball.v, pose.n, vel), seat, serve, aim);
  const paddles: TTState["paddles"] = [s.paddles[0], s.paddles[1]];
  paddles[seat] = { p: pose.p, n: pose.n, v: vel, at: s.tick };
  const r = onHit(s.rules, seat);
  const next: TTState = { ...s, phase: "rally", phaseAt: serve ? s.tick : s.phaseAt, ball: { p: s.ball.p, v, live: true }, paddles, rules: r.r };
  return { s: r.outcome ? settle(next, r.outcome, events) : next, events };
}

/** Ticks a claim may be older than the newest state. */
export const claimMaxAge = (slackMs = 0): number => Math.ceil(((CLAIM_MAX_AGE_MS + Math.max(0, slackMs)) / 1000) * TICK_HZ);

/**
 * The server's check of a claimed hit (design: "Hit check"). Accepted only when all hold:
 * 1. the claim is at most 250 ms (plus the seat's slack) old and at most 2 ticks ahead;
 * 2. the ball is in play, on the hitter's side and coming at them, and it is their turn;
 * 3. the ball is within paddle radius + ball radius + REACH_TOL of the claimed paddle;
 * 4. the claimed paddle is in the seat's box and could have got there from its last input;
 * 5. the claimed paddle speed is within the cap.
 */
export function checkClaim(
  history: StateHistory<TTState, PaddlePose>,
  seat: number,
  c: HitClaim,
  ctx: ClaimContext = {},
): ClaimResult<TTState, TTEvent> {
  if (seat !== 0 && seat !== 1) return { ok: false, why: "not a seat" };
  const now = history.latestTick;
  if (now < 0) return { ok: false, why: "no state" };
  if (c.tick < now - claimMaxAge(ctx.slackMs)) return { ok: false, why: "too old" };
  if (c.tick > now + CLAIM_MAX_AHEAD) return { ok: false, why: "too new" };
  const tick = Math.min(c.tick, now);
  const s = history.at(tick);
  if (!s) return { ok: false, why: "too old" };

  const ball = s.ball;
  if (!ball.live || (s.phase !== "toss" && s.phase !== "rally")) return { ok: false, why: "ball not in play" };
  if (s.phase === "toss") {
    if (seat !== s.rules.server) return { ok: false, why: "not your serve" };
  } else {
    if (s.rules.lastHitter === seat) return { ok: false, why: "not your turn" };
    const f = facing(seat);
    if (ball.p[0] * f > 0) return { ok: false, why: "ball on the other side" };
    if (ball.v[0] * f >= 0) return { ok: false, why: "ball moving away" };
  }
  if (dist(ball.p, c.pose.p) > PADDLE_R + BALL_R + REACH_TOL) return { ok: false, why: "out of reach" };
  if (!inBox(seat, c.pose.p, REACH_TOL)) return { ok: false, why: "paddle out of its box" };
  const pad = s.paddles[seat];
  if (pad.at >= 0) {
    const gap = Math.max(0, tick - pad.at) / TICK_HZ + INPUT_GAP_S;
    if (dist(pad.p, c.pose.p) > PADDLE_MAX_SPEED * gap + REACH_TOL) return { ok: false, why: "paddle moved too far" };
  }
  if (len(c.vel) > PADDLE_MAX_SPEED + 1e-6) return { ok: false, why: "swing too fast" };
  const r = applyHit(s, seat, c.pose, c.vel);
  return { ok: true, tick, s: r.s, events: r.events };
}
