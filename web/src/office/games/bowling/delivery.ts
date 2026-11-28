// The bowler's delivery as plain numbers (games/bowling): where the body is on the approach and
// how it is posed at `t` seconds into a throw. A four-step approach from the address spot: the
// push-away, the arm swinging back and through, the slide on the last step with the ball let go at
// the foul line, the follow-through held while the ball rolls, then back to standing. The lane
// layer drives the player's body from it (a puppet) and starts the roll at `RELEASE_T`.
//
// Lane frame: y down the lane from the foul line (negative on the approach), x across (+ right).
// The ball is in the right hand, so the body stands a little left of the ball's line. Pure.

/** Where the bowler waits with the ball: feet this far behind the foul line. */
export const ADDRESS_Y = -3.1;
/** The right hand's line is this far right of the body's centre. */
export const HAND_SIDE = 0.2;
/** The walk: feet move from the address to here, then slide to `SLIDE_Y`. */
const WALK_END_Y = -0.85;
const SLIDE_Y = -0.42;
const WALK_T = 0.92;
const SLIDE_T = 1.3;
/** The ball leaves the hand at this moment (seconds into the delivery). */
export const RELEASE_T = 1.1;
/** The follow-through is held until here, then the body straightens. */
const HOLD_T = 2.6;
const RECOVER_T = 3.2;
/** The whole delivery. */
export const DELIVERY_T = RECOVER_T;

export type BodyPose = { arm: number; elbow: number; lunge: number; lean: number };
export type DeliveryFrame = BodyPose & {
  /** The body's feet, lane y. */
  y: number;
  /** Ground speed (m/s), for the walk clip's pace. */
  speed: number;
  clip: "walk" | "idle";
  /** The ball is still in the hand. */
  holding: boolean;
};

/** Standing at the address, the ball held at the waist in front. */
export const ADDRESS: BodyPose = { arm: 0.5, elbow: 1.35, lunge: 0, lean: 0.06 };

const clamp01 = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u);
const smooth = (u: number) => {
  const k = clamp01(u);
  return k * k * (3 - 2 * k);
};
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
/** Keyframes (time, value), eased between. */
function track(keys: readonly (readonly [number, number])[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    if (t <= t1) {
      const [t0, v0] = keys[i - 1];
      return lerp(v0, v1, smooth((t - t0) / (t1 - t0)));
    }
  }
  return keys[keys.length - 1][1];
}

const ARM = [
  [0, ADDRESS.arm],
  [0.22, 0.85],
  [0.62, -1.35],
  [RELEASE_T, 0.3],
  [1.5, 2.05],
  [HOLD_T, 1.9],
  [RECOVER_T, 0],
] as const;
const ELBOW = [
  [0, ADDRESS.elbow],
  [0.22, 0.25],
  [0.6, 0.05],
  [RELEASE_T, 0.05],
  [1.5, 0.55],
  [HOLD_T, 0.5],
  [RECOVER_T, 0],
] as const;
const LUNGE = [
  [0, 0],
  [0.7, 0.1],
  [1.05, 1],
  [HOLD_T, 1],
  [RECOVER_T, 0],
] as const;
const LEAN = [
  [0, ADDRESS.lean],
  [0.6, 0.2],
  [1.05, 0.42],
  [HOLD_T, 0.38],
  [RECOVER_T, 0],
] as const;

/** The feet's lane y: an easing-in walk, then a slide that slows to a stop. */
function feetAt(t: number): number {
  if (t <= 0) return ADDRESS_Y;
  if (t < WALK_T) {
    const u = t / WALK_T;
    // Starts slow and builds speed, as a bowler's steps do.
    return lerp(ADDRESS_Y, WALK_END_Y, u * u * (1.6 - 0.6 * u));
  }
  if (t < SLIDE_T) {
    const u = (t - WALK_T) / (SLIDE_T - WALK_T);
    return lerp(WALK_END_Y, SLIDE_Y, 1 - (1 - u) * (1 - u));
  }
  return SLIDE_Y;
}

/** The delivery at `t` seconds. */
export function deliveryAt(t: number): DeliveryFrame {
  const y = feetAt(t);
  const dt = 1 / 60;
  const speed = Math.abs(feetAt(t + dt) - y) / dt;
  return {
    y,
    speed,
    clip: t > 0 && t < WALK_T ? "walk" : "idle",
    holding: t < RELEASE_T,
    arm: track(ARM, t),
    elbow: track(ELBOW, t),
    lunge: track(LUNGE, t),
    lean: track(LEAN, t),
  };
}

/** The body's centre across the approach for a ball line `stand`. */
export const bodyX = (stand: number): number => stand - HAND_SIDE;
