// Ball physics for table tennis: one fixed step at a time, deterministic (only + - * / and
// Math.sqrt, no randomness, no clock), the same code on the server and in client prediction.
//
// Per step: gravity and quadratic drag change the velocity (semi-implicit Euler), then the ball
// moves in a straight line for the step, meeting the table top, the net and the floor along the
// way with swept tests, so a fast ball cannot pass through the net. A live ball goes out (dead)
// once its centre drops below the table top, or when it flies far from the table.

import { len, type Vec3 } from "../vec";
import {
  BALL_MAX_SPEED,
  BALL_R,
  DRAG_K,
  FAR_X,
  FAR_Z,
  FLOOR_E,
  GRAVITY,
  NET_CLIP_KEEP,
  NET_E,
  NET_H,
  NET_OVERHANG,
  PADDLE_R,
  REST_VY,
  TABLE_E,
  TABLE_HALF_L,
  TABLE_HALF_W,
  TABLE_KEEP,
  TABLE_Y,
} from "./constants";
import type { Ball, Seat } from "./types";

export type PhysEvent = { k: "bounce"; side: Seat } | { k: "net" } | { k: "out" };

/** Height of the ball's centre when it rests on the table top. */
export const TABLE_TOP = TABLE_Y + BALL_R;
const NET_TOP = TABLE_Y + NET_H;
const EPS = 1e-9;

/** The side of the table a point is over: 0 for x < 0, 1 otherwise. */
export const sideOf = (x: number): Seat => (x < 0 ? 0 : 1);

/** True when (x, z) is over the playing surface. */
export const overTable = (x: number, z: number): boolean => Math.abs(x) <= TABLE_HALF_L && Math.abs(z) <= TABLE_HALF_W;

/** Velocity after one step of gravity and drag, capped at BALL_MAX_SPEED. */
export function accelerate(v: Vec3, dt: number): Vec3 {
  const speed = len(v);
  const k = DRAG_K * speed;
  let vx = v[0] - k * v[0] * dt;
  let vy = v[1] - (GRAVITY + k * v[1]) * dt;
  let vz = v[2] - k * v[2] * dt;
  const s = Math.sqrt(vx * vx + vy * vy + vz * vz);
  if (s > BALL_MAX_SPEED) {
    const f = BALL_MAX_SPEED / s;
    vx *= f;
    vy *= f;
    vz *= f;
  }
  return [vx, vy, vz];
}

type Contact = { t: number; kind: "table" | "net" | "floor" };

/** Earliest contact on the straight move from `p` by `d` (fraction in [0, 1]), or null. */
function firstContact(p: Vec3, d: Vec3): Contact | null {
  let best: Contact | null = null;
  const take = (t: number, kind: Contact["kind"]) => {
    if (t >= 0 && t <= 1 && (!best || t < best.t)) best = { t, kind };
  };
  // Table top: moving down through the resting height, over the surface at contact.
  if (d[1] < 0 && p[1] >= TABLE_TOP - EPS && p[1] + d[1] < TABLE_TOP) {
    const t = (TABLE_TOP - p[1]) / d[1];
    if (overTable(p[0] + d[0] * t, p[2] + d[2] * t)) take(Math.max(0, t), "table");
  }
  // Net: the ball's surface reaching the plane x = 0 from either side.
  const s = p[0] > 0 ? 1 : p[0] < 0 ? -1 : 0;
  if (s !== 0 && d[0] * s < 0 && p[0] * s >= BALL_R - EPS && (p[0] + d[0]) * s < BALL_R) {
    const t = Math.max(0, (s * BALL_R - p[0]) / d[0]);
    const y = p[1] + d[1] * t;
    const z = p[2] + d[2] * t;
    if (y >= TABLE_Y && y <= NET_TOP + BALL_R && Math.abs(z) <= TABLE_HALF_W + NET_OVERHANG + BALL_R) take(t, "net");
  }
  // Floor.
  if (d[1] < 0 && p[1] >= BALL_R - EPS && p[1] + d[1] < BALL_R) take(Math.max(0, (BALL_R - p[1]) / d[1]), "floor");
  return best;
}

/** One fixed step of the ball. Events are reported only for a live ball. */
export function stepBall(ball: Ball, dt: number): { ball: Ball; events: PhysEvent[] } {
  const events: PhysEvent[] = [];
  let v = accelerate(ball.v, dt);
  let p = ball.p;
  let live = ball.live;
  let remaining = dt;
  for (let i = 0; i < 4 && remaining > 0; i++) {
    const d: Vec3 = [v[0] * remaining, v[1] * remaining, v[2] * remaining];
    const c = firstContact(p, d);
    if (!c) {
      p = [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
      break;
    }
    const at: Vec3 = [p[0] + d[0] * c.t, p[1] + d[1] * c.t, p[2] + d[2] * c.t];
    remaining *= 1 - c.t;
    if (c.kind === "table") {
      const vy = -v[1] * TABLE_E;
      v = [v[0] * TABLE_KEEP, vy < REST_VY ? 0 : vy, v[2] * TABLE_KEEP];
      p = [at[0], TABLE_TOP, at[2]];
      if (live) events.push({ k: "bounce", side: sideOf(at[0]) });
    } else if (c.kind === "net") {
      const s = at[0] > 0 ? 1 : -1;
      if (at[1] > NET_TOP) {
        // Clips the top of the net and rolls over, slowed.
        v = [v[0] * NET_CLIP_KEEP, Math.max(v[1], 0) * 0.5 + 0.3, v[2] * 0.8];
        p = [-s * (BALL_R + 1e-6), at[1], at[2]];
      } else {
        // Stopped by the net: drops on the side it came from.
        v = [-v[0] * NET_E, Math.min(v[1], 0), v[2] * 0.5];
        p = [s * (BALL_R + 1e-6), at[1], at[2]];
      }
      if (live) events.push({ k: "net" });
    } else {
      const vy = -v[1] * FLOOR_E;
      v = [v[0] * 0.8, vy < REST_VY ? 0 : vy, v[2] * 0.8];
      p = [at[0], BALL_R, at[2]];
    }
  }
  if (live && (p[1] < TABLE_Y || Math.abs(p[0]) > FAR_X || Math.abs(p[2]) > FAR_Z)) {
    live = false;
    events.push({ k: "out" });
  }
  return { ball: { p, v, live }, events };
}

/**
 * Where along the ball's move from `b0` to `b1` it meets a paddle disc (centre `pad0` moving to
 * `pad1`, unit face normal `n`), as a fraction in [0, 1], or null. Swept, so a fast ball or a fast
 * swing cannot pass through. Used by the client to find its own hits in its prediction.
 */
export function sweptPaddle(b0: Vec3, b1: Vec3, pad0: Vec3, pad1: Vec3, n: Vec3): number | null {
  // Work relative to the paddle, so its motion counts too.
  const r0: Vec3 = [b0[0] - pad0[0], b0[1] - pad0[1], b0[2] - pad0[2]];
  const r1: Vec3 = [b1[0] - pad1[0], b1[1] - pad1[1], b1[2] - pad1[2]];
  const d0 = r0[0] * n[0] + r0[1] * n[1] + r0[2] * n[2];
  const d1 = r1[0] * n[0] + r1[1] * n[1] + r1[2] * n[2];
  const side = d0 >= 0 ? 1 : -1;
  // Already touching the face and closing in: contact at the start.
  let t: number;
  if (Math.abs(d0) <= BALL_R) {
    if ((d1 - d0) * side >= 0) return null;
    t = 0;
  } else {
    // Must reach the face from its side within the step.
    if (d1 * side > BALL_R) return null;
    t = (d0 - side * BALL_R) / (d0 - d1);
  }
  if (!(t >= 0 && t <= 1)) return null;
  const r: Vec3 = [r0[0] + (r1[0] - r0[0]) * t, r0[1] + (r1[1] - r0[1]) * t, r0[2] + (r1[2] - r0[2]) * t];
  const dn = r[0] * n[0] + r[1] * n[1] + r[2] * n[2];
  const lat = Math.sqrt(Math.max(0, r[0] * r[0] + r[1] * r[1] + r[2] * r[2] - dn * dn));
  return lat <= PADDLE_R + BALL_R * 0.5 ? t : null;
}
