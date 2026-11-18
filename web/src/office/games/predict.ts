// Client prediction for table tennis (pure, tested).
//
// - The ball: from the newest server snapshot, the shared `step` runs forward to the estimated
//   server tick now, with this player's own paddle as its input. A new snapshot re-predicts; the
//   jump between the old and new prediction is hidden by a render offset that fades over
//   BLEND_MS when it is under SNAP_M, and shown at once (a snap) when bigger.
// - Hits: while predicting, the player's own paddle is swept against the ball. On contact the hit
//   is applied at once (optimistic) and a claim is returned for the caller to send. Until the
//   server answers, snapshots that do not have the hit yet are re-predicted with it put back in.
//   `refused` drops it, so the next snapshot rolls the ball back to the server's path.
// - Paddles and the spectators' ball: short interpolation buffers by tick.

import { tt } from "../../shared/net/games";

type S = tt.TTState;
type Vec3 = tt.Vec3;

export const BLEND_MS = 100;
export const SNAP_M = 0.15;
/** A claim the server has not answered within this long is given up. */
export const PENDING_MS = 600;
/** Most ticks predicted ahead of a snapshot (a stalled connection does not run away). */
export const MAX_AHEAD = 30;

export type Claim = tt.HitClaim;
export type Pending = { claim: Claim; seat: tt.Seat; at: number };

export type Predictor = {
  /** The predicted state (at `s.tick`), or null before the first snapshot. */
  s: S | null;
  /** Render offset added to the ball, fading out from `offAt`. */
  off: Vec3;
  offAt: number;
  pending: Pending | null;
};

export const createPredictor = (): Predictor => ({ s: null, off: [0, 0, 0], offAt: 0, pending: null });

export type Mine = { seat: tt.Seat; pose: tt.PaddlePose } | null;

/** One predicted step with the player's own paddle as input. */
function stepWith(s: S, mine: Mine): S {
  const inputs: (tt.PaddlePose | null)[] = [null, null];
  if (mine) inputs[mine.seat] = mine.pose;
  return tt.step(s, inputs).s;
}

/** Steps `s` to `tick` (at most MAX_AHEAD ticks), re-applying a pending hit at its tick. */
function runTo(s: S, tick: number, mine: Mine, pending: Pending | null): S {
  let cur = s;
  const end = Math.min(tick, s.tick + MAX_AHEAD);
  while (cur.tick < end) {
    if (pending && cur.tick === pending.claim.tick && cur.rules.lastHitter !== pending.seat) cur = tt.applyHit(cur, pending.seat, pending.claim.pose, pending.claim.vel).s;
    cur = stepWith(cur, mine);
  }
  if (pending && cur.tick === pending.claim.tick && cur.rules.lastHitter !== pending.seat) cur = tt.applyHit(cur, pending.seat, pending.claim.pose, pending.claim.vel).s;
  return cur;
}

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The render offset left at `now`. */
export function offsetAt(p: Predictor, now: number): Vec3 {
  const k = Math.max(0, 1 - (now - p.offAt) / BLEND_MS);
  return [p.off[0] * k, p.off[1] * k, p.off[2] * k];
}

/** Where to draw the ball at `now`: the prediction plus the fading correction. */
export function renderBall(p: Predictor, now: number): Vec3 | null {
  if (!p.s) return null;
  const o = offsetAt(p, now);
  return [p.s.ball.p[0] + o[0], p.s.ball.p[1] + o[1], p.s.ball.p[2] + o[2]];
}

/**
 * Takes a server snapshot and re-predicts to `tick` (the estimated server tick now). Returns what
 * happened to the ball: "first", "blend" (a small correction, faded out), "snap" (a big one,
 * shown at once) or "kept" (the snapshot predates a pending hit's answer, so it was not used).
 */
export function onSnapshot(p: Predictor, snap: S, tick: number, mine: Mine, now: number): "first" | "blend" | "snap" | "kept" {
  const pend = p.pending;
  if (pend) {
    if (snap.tick >= pend.claim.tick && snap.rules.lastHitter === pend.seat) p.pending = null; // accepted
    else if (now - pend.at > PENDING_MS) p.pending = null; // no answer: give up
    else if (snap.tick > pend.claim.tick) return "kept"; // sent before the claim arrived
  }
  const next = runTo(snap, Math.max(tick, snap.tick), mine, p.pending);
  const prev = p.s;
  p.s = next;
  if (!prev) {
    p.off = [0, 0, 0];
    return "first";
  }
  // Compare where the old prediction would draw the ball now with the new one.
  const old = prev.tick < next.tick ? runTo(prev, next.tick, mine, null) : prev;
  const shown = renderBallFrom(old, offsetAt(p, now));
  const err: Vec3 = [shown[0] - next.ball.p[0], shown[1] - next.ball.p[1], shown[2] - next.ball.p[2]];
  if (dist(shown, next.ball.p) < SNAP_M && old.ball.live === next.ball.live) {
    p.off = err;
    p.offAt = now;
    return "blend";
  }
  p.off = [0, 0, 0];
  return "snap";
}

const renderBallFrom = (s: S, o: Vec3): Vec3 => [s.ball.p[0] + o[0], s.ball.p[1] + o[1], s.ball.p[2] + o[2]];

/** True when the server would let `seat` hit the ball in `s` (the claim check's turn rules). */
export function mayHit(s: S, seat: tt.Seat): boolean {
  if (!s.ball.live) return false;
  if (s.phase === "toss") return seat === s.rules.server;
  if (s.phase !== "rally" || s.rules.lastHitter === seat) return false;
  const f = tt.facing(seat);
  return s.ball.p[0] * f <= 0 && s.ball.v[0] * f < 0;
}

/**
 * Predicts forward to `tick` with the player's own paddle, which moved from `prevPose` to `pose`
 * since the last call. On contact applies the hit at once and returns the claim to send.
 */
export function advance(p: Predictor, tick: number, mine: Mine, prevPose: tt.PaddlePose | null, now: number): Claim | null {
  if (!p.s) return null;
  let claim: Claim | null = null;
  const end = Math.min(tick, p.s.tick + MAX_AHEAD);
  while (p.s.tick < end) {
    const before: S = p.s;
    const after: S = stepWith(before, mine);
    if (!claim && mine && !p.pending && mayHit(before, mine.seat)) {
      const from = prevPose?.p ?? mine.pose.p;
      const t = tt.sweptPaddle(before.ball.p, after.ball.p, from, mine.pose.p, mine.pose.n);
      if (t !== null) {
        // Claim at whichever tick the ball was nearer the contact.
        const at: S = t < 0.5 ? before : after;
        if (mayHit(at, mine.seat)) {
          claim = { tick: at.tick, pose: { p: mine.pose.p, n: mine.pose.n }, vel: mine.pose.v };
          p.pending = { claim, seat: mine.seat, at: now };
          const hit = tt.applyHit(at, mine.seat, claim.pose, claim.vel).s;
          p.s = at === before ? stepWith(hit, mine) : hit;
          p.off = [0, 0, 0];
          continue;
        }
      }
    }
    p.s = after;
  }
  return claim;
}

/** The server refused the pending hit: drop it; the next snapshot rolls the ball back. */
export function refused(p: Predictor, tick: number): void {
  if (p.pending && (tick < 0 || p.pending.claim.tick === tick)) p.pending = null;
}

// --- Interpolation buffers ---------------------------------------------------------------------

export type Sample<T> = { tick: number; v: T };
export type Buffer<T> = Sample<T>[];

/** Adds a sample (older or repeated ticks are ignored) and keeps the last `keep`. */
export function pushSample<T>(buf: Buffer<T>, tick: number, v: T, keep = 12): void {
  const last = buf[buf.length - 1];
  if (last && tick <= last.tick) return;
  buf.push({ tick, v });
  if (buf.length > keep) buf.splice(0, buf.length - keep);
}

/** The value at `tick` between the samples around it (held at the ends), or null when empty. */
export function sampleAt<T>(buf: Buffer<T>, tick: number, lerp: (a: T, b: T, k: number) => T): T | null {
  if (buf.length === 0) return null;
  if (tick <= buf[0].tick) return buf[0].v;
  for (let i = 0; i < buf.length - 1; i++) {
    const a = buf[i];
    const b = buf[i + 1];
    if (tick < b.tick) return lerp(a.v, b.v, (tick - a.tick) / (b.tick - a.tick));
  }
  return buf[buf.length - 1].v;
}

const lerp3 = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Paddle poses: position and face blended, the face renormalised. */
export function lerpPose(a: tt.PaddlePose, b: tt.PaddlePose, k: number): tt.PaddlePose {
  const n = lerp3(a.n, b.n, k);
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  return { p: lerp3(a.p, b.p, k), n: [n[0] / l, n[1] / l, n[2] / l], v: lerp3(a.v, b.v, k) };
}

export const lerpVec = lerp3;

// --- Clock -------------------------------------------------------------------------------------

/** The estimated server tick at local time `now`, from the newest snapshot and the clock offset. */
export function tickNow(snapTick: number, snapSt: number, offset: number, now: number): number {
  return snapTick + ((now + offset - snapSt) * tt.TICK_HZ) / 1000;
}

/** A clock offset (server - local, ms) from a pong: server time plus half the round trip. */
export const offsetFromPong = (st: number, sentAt: number, now: number): number => st + (now - sentAt) / 2 - now;
