// The match flow: the first state, and one fixed tick. Each tick takes the seats' new paddle
// poses (clamped into their boxes), moves the ball (physics.ts) and feeds what happened to the
// rules (rules.ts). Hits are not part of a tick: they arrive as claims (hit.ts).
//
// Phases: hold (the server holds the ball in front of their paddle) -> toss (tossed up, the
// server may strike it) -> rally -> dead (a point or a let; a pause longer than the server's point
// grace) -> hold for the next serve, or over.

import { seeded, type Vec3 } from "../vec";
import {
  DEAD_TICKS,
  DT,
  facing,
  HOLD_AHEAD,
  HOLD_TICKS,
  HOLD_UP,
  TABLE_HALF_L,
  TOSS_VY_MAX,
  TOSS_VY_MIN,
} from "./constants";
import { clampPose, PADDLE_DEPTH, restPose } from "./paddleMap";
import { stepBall } from "./physics";
import { award, initRules, onBounce, onNet, onOut, type Outcome, replayServe } from "./rules";
import type { Paddle, PaddlePose, Seat, TTEvent, TTState } from "./types";

const paddleAt = (pose: PaddlePose, at: number): Paddle => ({ p: pose.p, n: pose.n, v: pose.v, at });

/**
 * Where the server holds the ball: above their paddle's height and side, a little ahead of the
 * paddles' rest depth (behind the end line), so a forward swing (a lunge) meets it.
 */
export function holdPoint(seat: Seat, pad: Paddle): Vec3 {
  const f = facing(seat);
  return [-f * (TABLE_HALF_L + PADDLE_DEPTH - HOLD_AHEAD), pad.p[1] + HOLD_UP, pad.p[2]];
}

/** The toss speed for a serve, from the match seed. */
export const tossVy = (seed: number, serve: number): number => TOSS_VY_MIN + (TOSS_VY_MAX - TOSS_VY_MIN) * seeded(seed, serve + 1);

/** The first state of a match: the seed picks the first server. */
export function init(seed: number): TTState {
  const firstServer: Seat = seeded(seed, 0) < 0.5 ? 0 : 1;
  const paddles: [Paddle, Paddle] = [paddleAt(restPose(0), -1), paddleAt(restPose(1), -1)];
  return {
    tick: 0,
    seed,
    phase: "hold",
    phaseAt: 0,
    serves: 0,
    ball: { p: holdPoint(firstServer, paddles[firstServer]), v: [0, 0, 0], live: false },
    paddles,
    rules: initRules(firstServer),
  };
}

/**
 * Applies a rules outcome: scores the point (or calls the let), kills the ball and starts the
 * pause. Adds the events to `events`.
 */
export function settle(s: TTState, outcome: Outcome, events: TTEvent[]): TTState {
  const dead = { ...s, phase: "dead" as const, phaseAt: s.tick, ball: { ...s.ball, live: false } };
  if (outcome.k === "let") {
    events.push({ k: "let" });
    return { ...dead, rules: replayServe(s.rules) };
  }
  const rules = award(s.rules, outcome.winner);
  events.push({ k: "point", winner: outcome.winner, reason: outcome.reason, score: [rules.score[0], rules.score[1]] });
  if (rules.winner !== null) events.push({ k: "over", winner: rules.winner, score: [rules.score[0], rules.score[1]] });
  return { ...dead, rules };
}

/** One fixed tick. `inputs[seat]` is a new paddle pose for that seat, or null to keep the last. */
export function step(s: TTState, inputs: readonly (PaddlePose | null)[]): { s: TTState; events: TTEvent[] } {
  const tick = s.tick + 1;
  const events: TTEvent[] = [];
  const paddles: [Paddle, Paddle] = [s.paddles[0], s.paddles[1]];
  for (const seat of [0, 1] as const) {
    const input = inputs[seat];
    if (input) paddles[seat] = paddleAt(clampPose(seat, input), tick);
  }
  let next: TTState = { ...s, tick, paddles };

  switch (s.phase) {
    case "over":
      return { s: next, events };
    case "hold": {
      const server = s.rules.server;
      const p = holdPoint(server, paddles[server]);
      if (tick - s.phaseAt < HOLD_TICKS) return { s: { ...next, ball: { p, v: [0, 0, 0], live: false } }, events };
      events.push({ k: "serve", seat: server });
      return { s: { ...next, phase: "toss", phaseAt: tick, ball: { p, v: [0, tossVy(s.seed, s.serves), 0], live: true } }, events };
    }
    case "dead": {
      const moved = stepBall(s.ball, DT).ball;
      if (tick - s.phaseAt < DEAD_TICKS) return { s: { ...next, ball: moved }, events };
      if (s.rules.winner !== null) return { s: { ...next, ball: moved, phase: "over", phaseAt: tick }, events };
      const server = s.rules.server;
      return {
        s: { ...next, phase: "hold", phaseAt: tick, serves: s.serves + 1, ball: { p: holdPoint(server, paddles[server]), v: [0, 0, 0], live: false } },
        events,
      };
    }
    case "toss":
    case "rally": {
      const moved = stepBall(s.ball, DT);
      next = { ...next, ball: moved.ball };
      let rules = s.rules;
      for (const e of moved.events) {
        events.push(e);
        const r = e.k === "bounce" ? onBounce(rules, e.side) : e.k === "net" ? onNet(rules) : onOut(rules);
        rules = r.r;
        if (r.outcome) return { s: settle({ ...next, rules }, r.outcome, events), events };
      }
      return { s: { ...next, rules }, events };
    }
  }
}
