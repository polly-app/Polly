// Table tennis state, input, claim and event types. Positions are in the table frame
// (constants.ts).

import type { Vec3 } from "../vec";

export type Seat = 0 | 1;

/** A paddle pose as a player sends it: centre, face normal (unit, toward the opponent), velocity. */
export type PaddlePose = { p: Vec3; n: Vec3; v: Vec3 };

/** A paddle in the state: its pose and the tick its last input arrived (-1: never). */
export type Paddle = PaddlePose & { at: number };

/** The ball. `live` is true while it is in play and its contacts count. */
export type Ball = { p: Vec3; v: Vec3; live: boolean };

/**
 * hold: the server holds the ball in front of their paddle.
 * toss: the ball is tossed; the server may hit it.
 * rally: the ball is in play after a hit.
 * dead: a point (or a let) was decided; waiting for the next serve.
 * over: the match is decided.
 */
export type Phase = "hold" | "toss" | "rally" | "dead" | "over";

export type Rules = {
  score: [number, number];
  firstServer: Seat;
  /** Who serves this point. */
  server: Seat;
  /** The last seat to hit the ball this point, or null before the serve is struck. */
  lastHitter: Seat | null;
  /** True from the serve until the receiver returns it. */
  serving: boolean;
  /** Bounces on each side since the last hit. */
  bounces: [number, number];
  /** The serve touched the net. */
  netOnServe: boolean;
  winner: Seat | null;
};

export type TTState = {
  /** Ticks since the match started. */
  tick: number;
  seed: number;
  phase: Phase;
  /** Tick the phase started. */
  phaseAt: number;
  /** Serves so far (lets included); picks each toss from the seed. */
  serves: number;
  ball: Ball;
  paddles: [Paddle, Paddle];
  rules: Rules;
};

/** A hit as the hitter's client reports it. */
export type HitClaim = { tick: number; pose: { p: Vec3; n: Vec3 }; vel: Vec3 };

/** Why a point ended, from the loser's side: the ball went out, into the net, etc. */
export type PointReason =
  | "out" // the hitter's ball left play without bouncing on the far side
  | "net" // a serve touched the net and did not land in
  | "missed" // the receiver let a good ball go past
  | "double-bounce" // the ball bounced twice on the receiver's side
  | "own-side" // a rally ball bounced on the hitter's own side
  | "missed-serve" // the server missed the toss
  | "fault" // a serve that did not bounce once on each side
  | "double-hit" // the same player hit twice in a row
  | "long"; // the receiver touched a ball that had not bounced on their side (it was long)

export type TTEvent =
  | { k: "serve"; seat: Seat }
  | { k: "hit"; seat: Seat }
  | { k: "bounce"; side: Seat }
  | { k: "net" }
  | { k: "out" }
  | { k: "let" }
  | { k: "point"; winner: Seat; reason: PointReason; score: [number, number] }
  | { k: "over"; winner: Seat; score: [number, number] };
