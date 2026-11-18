// A scripted table tennis bot and a server-side match loop for tests: the bots move their paddles
// toward the ball and claim hits through checkClaim, as real clients would.

import { StateHistory } from "../kit";
import { tt } from "..";
import { seeded, type Vec3 } from "../vec";

type S = tt.TTState;
type Pose = tt.PaddlePose;

/** swing: forward paddle speed (m/s); miss: share of returns a bot whiffs (seeded). */
export type BotOpts = { swing: number; lift?: number; miss?: number };

/** The bot's pose for a seat this tick: chase the ball's height and side within the box. */
export function botPose(s: S, seat: tt.Seat): Pose {
  const f = tt.facing(seat);
  const box = tt.paddleBox(seat);
  const pad = s.paddles[seat];
  const b = s.ball;
  const x = -f * (tt.TABLE_HALF_L + tt.PADDLE_DEPTH);
  // Aim for where the ball will cross the paddle plane, else its current spot.
  let ty = b.p[1];
  let tz = b.p[2];
  if (b.v[0] * f < 0 && Math.abs(b.v[0]) > 0.1) {
    let ball = b;
    for (let i = 0; i < 90; i++) {
      if ((ball.p[0] - x) * f <= 0) break;
      ball = tt.stepBall(ball, tt.DT).ball;
    }
    ty = ball.p[1];
    tz = ball.p[2];
  }
  const target: Vec3 = [x, Math.min(Math.max(ty, box.min[1]), box.max[1]), Math.min(Math.max(tz, box.min[2]), box.max[2])];
  const step = (tt.PADDLE_MAX_SPEED * 0.6) / tt.TICK_HZ;
  const d: Vec3 = [target[0] - pad.p[0], target[1] - pad.p[1], target[2] - pad.p[2]];
  const l = Math.hypot(...d);
  const k = l > step ? step / l : 1;
  const p: Vec3 = [pad.p[0] + d[0] * k, pad.p[1] + d[1] * k, pad.p[2] + d[2] * k];
  return { p, n: tt.faceNormal(seat, 0, tt.BASE_PITCH), v: [0, 0, 0] };
}

export type MatchLog = { s: S; events: tt.TTEvent[]; hits: number; refused: number; ticks: number };

/** Runs a server-side match between two bots until it is over or `maxTicks` pass. */
export function botMatch(seed: number, opts: BotOpts, maxTicks = 60 * 60 * 15): MatchLog {
  const def = tt.tableTennis;
  const h = new StateHistory<S, Pose>(def.historyTicks);
  let s = def.init(seed);
  h.push(s.tick, s);
  const events: tt.TTEvent[] = [];
  let hits = 0;
  let refused = 0;
  let ticks = 0;
  while (!def.isOver(s) && ticks < maxTicks) {
    const inputs: (Pose | null)[] = ticks % 2 === 0 ? [botPose(s, 0), botPose(s, 1)] : [null, null];
    h.setInputs(s.tick, inputs);
    const r = def.step(s, inputs);
    s = r.s;
    events.push(...r.events);
    h.push(s.tick, s);
    ticks++;
    // Each bot claims a hit when the ball comes within reach of its paddle.
    for (const seat of [0, 1] as const) {
      const pad = s.paddles[seat];
      const b = s.ball;
      if (!b.live) continue;
      if (s.phase === "rally" && s.rules.lastHitter === seat) continue;
      if (s.phase === "toss" && (seat !== s.rules.server || b.v[1] > 0)) continue;
      // Swing: the paddle lunges forward from its rest depth to meet the ball.
      const f = tt.facing(seat);
      const p: Vec3 = [tt.lungeX(seat, opts.swing), pad.p[1], pad.p[2]];
      const near = Math.hypot(b.p[0] - p[0], b.p[1] - p[1], b.p[2] - p[2]) < tt.PADDLE_R + tt.BALL_R + 0.06;
      if (!near) continue;
      // A seeded whiff on some returns, so rallies end.
      if (s.phase === "rally" && seeded(seed + 1000 * seat, hits) < (opts.miss ?? 0)) continue;
      const vel: Vec3 = [f * opts.swing, opts.lift ?? 0, 0];
      const c = def.checkClaim(h, seat, { tick: s.tick, pose: { p, n: pad.n }, vel });
      if (c.ok) {
        hits++;
        events.push(...c.events);
        h.push(c.tick, c.s);
        s = c.s;
      } else refused++;
    }
  }
  return { s, events, hits, refused, ticks };
}
