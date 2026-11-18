// Guards for what a table tennis client sends: a paddle pose, a hit claim, a phone's orientation.
// Each returns a clamped copy or null, like shared/net's validate.ts. Seat boxes are applied later
// (the step clamps, the claim check refuses), since a guard does not know the seat.

import { capLength, isFiniteVec, len, normalize, quatNormalize, type Quat, type Vec3 } from "../vec";
import { PADDLE_MAX_SPEED } from "./constants";
import type { HitClaim, PaddlePose } from "./types";

/** Anything past this far from the table centre (per axis) is nonsense, not a pose. */
const MAX_COORD = 10;
/** A claim's velocity is refused above the cap by the check; this only rejects garbage. */
const MAX_CLAIM_SPEED = 100;
/** DeviceMotion rotationRate cap, degrees per second. */
export const MAX_RATE = 4000;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isPos = (x: unknown): x is Vec3 => isFiniteVec(x) && x.every((c) => Math.abs(c) <= MAX_COORD);
const unit = (x: unknown): Vec3 | null => (isFiniteVec(x) && len(x) > 1e-6 ? normalize(x) : null);

/** A player's paddle pose `{ p, n, v }`: finite, near the table, unit normal, speed capped. */
export function validPose(x: unknown): PaddlePose | null {
  if (!isObj(x) || !isPos(x.p) || !isFiniteVec(x.v)) return null;
  const n = unit(x.n);
  if (!n) return null;
  return { p: [x.p[0], x.p[1], x.p[2]], n, v: capLength([x.v[0], x.v[1], x.v[2]], PADDLE_MAX_SPEED) };
}

/** A hit claim `{ tick, pose: { p, n }, vel }`. */
export function validClaim(x: unknown): HitClaim | null {
  if (!isObj(x) || !isObj(x.pose)) return null;
  const tick = x.tick;
  if (typeof tick !== "number" || !Number.isInteger(tick) || tick < 0 || tick > 1e9) return null;
  const { p } = x.pose;
  const n = unit(x.pose.n);
  if (!isPos(p) || !n || !isFiniteVec(x.vel) || len(x.vel) > MAX_CLAIM_SPEED) return null;
  return { tick, pose: { p: [p[0], p[1], p[2]], n }, vel: [x.vel[0], x.vel[1], x.vel[2]] };
}

export type PhoneInput = { q: Quat; rate: Vec3 };

/** A phone's input `{ q, rate }`: q a non-zero quaternion (normalised), rate in deg/s (capped). */
export function validPhoneInput(x: unknown): PhoneInput | null {
  if (!isObj(x)) return null;
  const { q, rate } = x;
  if (!Array.isArray(q) || q.length !== 4 || !q.every((c) => typeof c === "number" && Number.isFinite(c))) return null;
  if (Math.hypot(q[0], q[1], q[2], q[3]) < 1e-6 || !isFiniteVec(rate)) return null;
  const r = rate.map((c) => Math.max(-MAX_RATE, Math.min(MAX_RATE, c))) as unknown as Vec3;
  return { q: quatNormalize([q[0], q[1], q[2], q[3]]), rate: [r[0], r[1], r[2]] };
}
