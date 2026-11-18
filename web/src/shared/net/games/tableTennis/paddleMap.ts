// Paddle boxes and the mouse and phone mappings to a paddle pose. Shared: the Mac client maps its
// mouse, the server maps a phone's orientation, and the step clamps every pose into its box.
//
// Each seat has a box at its end of the table (constants.ts): BOX_HALF_Z either side of the centre
// line, BOX_MIN_Y to BOX_MAX_Y high, BOX_BEHIND_MIN to BOX_BEHIND_MAX behind the end line. From a
// player's view, "forward" is toward the opponent (facing(seat) along x), "right" is
// (0, 0, facing(seat)) and "up" is +y.

import { capLength, clamp, len, normalize, quatConj, quatMul, quatNormalize, quatRotate, type Quat, type Vec3 } from "../vec";
import {
  BOX_BEHIND_MAX,
  BOX_BEHIND_MIN,
  BOX_HALF_Z,
  BOX_MAX_Y,
  BOX_MIN_Y,
  facing,
  PADDLE_MAX_SPEED,
  TABLE_HALF_L,
} from "./constants";
import type { PaddlePose, Seat } from "./types";

// --- Mapping constants -----------------------------------------------------------------------
/** Depth of a mouse or phone paddle behind the end line. */
export const PADDLE_DEPTH = 0.35;
/** The face leans back this much (radians) at rest, so a still paddle lifts the ball a little. */
export const BASE_PITCH = 0.12;
/** Face turn per m/s of sideways or vertical paddle speed (mouse). */
export const TILT_PER_MPS = 0.08;
export const MAX_YAW = 0.6;
export const MAX_PITCH = 0.5;
/** Forward push per m/s of mouse swipe speed: moving faster hits harder. */
export const SWIPE_FORWARD = 0.8;
/** A swing pushes the paddle forward from its rest depth: metres per m/s, up to LUNGE_MAX. */
export const LUNGE_PER_MPS = 0.05;
export const LUNGE_MAX = PADDLE_DEPTH - BOX_BEHIND_MIN;
/** Phone: metres of sideways travel per radian of turn, and the arm length for swing speed. */
export const PHONE_LATERAL_PER_RAD = 1.4;
export const PHONE_ARM = 0.45;
/** Phone: share of the phone's own turn and tilt that goes into the paddle face. */
export const PHONE_FACE_SHARE = 0.5;
const DEG = Math.PI / 180;

// --- Boxes -----------------------------------------------------------------------------------

export type Box = { min: Vec3; max: Vec3 };

/** A seat's paddle box in the table frame. */
export function paddleBox(seat: Seat): Box {
  const near = TABLE_HALF_L + BOX_BEHIND_MIN;
  const far = TABLE_HALF_L + BOX_BEHIND_MAX;
  return seat === 0
    ? { min: [-far, BOX_MIN_Y, -BOX_HALF_Z], max: [-near, BOX_MAX_Y, BOX_HALF_Z] }
    : { min: [near, BOX_MIN_Y, -BOX_HALF_Z], max: [far, BOX_MAX_Y, BOX_HALF_Z] };
}

export function clampToBox(seat: Seat, p: Vec3): Vec3 {
  const b = paddleBox(seat);
  return [clamp(p[0], b.min[0], b.max[0]), clamp(p[1], b.min[1], b.max[1]), clamp(p[2], b.min[2], b.max[2])];
}

/** True when `p` is inside the seat's box grown by `tol`. */
export function inBox(seat: Seat, p: Vec3, tol = 0): boolean {
  const b = paddleBox(seat);
  for (let i = 0; i < 3; i++) if (p[i] < b.min[i] - tol || p[i] > b.max[i] + tol) return false;
  return true;
}

/** A pose made safe for a seat: centre in its box, a unit normal, speed capped. */
export function clampPose(seat: Seat, pose: PaddlePose): PaddlePose {
  return {
    p: clampToBox(seat, pose.p),
    n: normalize(pose.n, [facing(seat), 0, 0]),
    v: capLength(pose.v, PADDLE_MAX_SPEED),
  };
}

/** Where a seat's paddle waits before any input: the middle of its box, face forward. */
export function restPose(seat: Seat): PaddlePose {
  const f = facing(seat);
  return { p: [-f * (TABLE_HALF_L + PADDLE_DEPTH), 1.0, 0], n: faceNormal(seat, 0, BASE_PITCH), v: [0, 0, 0] };
}

/** The face normal of a seat's paddle turned `yaw` to the player's right and tilted `pitch` up. */
export function faceNormal(seat: Seat, yaw: number, pitch: number): Vec3 {
  const f = facing(seat);
  const cp = Math.cos(pitch);
  return [f * cp * Math.cos(yaw), Math.sin(pitch), f * cp * Math.sin(yaw)];
}

/** The x of a seat's paddle swinging at `speed` m/s: its rest depth, pushed forward by the swing. */
export function lungeX(seat: Seat, speed: number): number {
  const f = facing(seat);
  return -f * (TABLE_HALF_L + PADDLE_DEPTH) + f * clamp(speed * LUNGE_PER_MPS, 0, LUNGE_MAX);
}

// --- Mouse -----------------------------------------------------------------------------------

/**
 * A paddle pose from the cursor. `u` runs 0 (left of the view) to 1 (right), `w` 0 (bottom) to 1
 * (top); `vel` is the paddle velocity from `VelocityTracker`. The face turns toward the way the
 * paddle moves, and a fast swipe also pushes forward (velocity and a lunge toward the net), so
 * moving faster hits harder and a swipe can meet a tossed ball.
 */
export function mouseToPose(seat: Seat, u: number, w: number, vel: Vec3 = [0, 0, 0]): PaddlePose {
  const f = facing(seat);
  const right = vel[2] * f;
  const yaw = clamp(right * TILT_PER_MPS, -MAX_YAW, MAX_YAW);
  const pitch = BASE_PITCH + clamp(vel[1] * TILT_PER_MPS, -MAX_PITCH, MAX_PITCH);
  const swipe = Math.sqrt(vel[1] * vel[1] + vel[2] * vel[2]);
  const v = capLength([f * swipe * SWIPE_FORWARD, vel[1], vel[2]], PADDLE_MAX_SPEED);
  const p: Vec3 = [lungeX(seat, len(v)), BOX_MIN_Y + clamp(w, 0, 1) * (BOX_MAX_Y - BOX_MIN_Y), f * (clamp(u, 0, 1) - 0.5) * 2 * BOX_HALF_Z];
  return { p, n: faceNormal(seat, yaw, pitch), v };
}

/** Paddle velocity from the last few positions (mean over up to `samples` - 1 gaps). */
export class VelocityTracker {
  private readonly pts: { p: Vec3; t: number }[] = [];

  constructor(private readonly samples = 3) {}

  /** Adds a position at time `t` (seconds) and returns the smoothed velocity. */
  push(p: Vec3, t: number): Vec3 {
    const last = this.pts[this.pts.length - 1];
    if (last && t <= last.t) this.pts.length = 0; // time went back: start over
    this.pts.push({ p, t });
    if (this.pts.length > this.samples) this.pts.shift();
    return this.velocity();
  }

  velocity(): Vec3 {
    if (this.pts.length < 2) return [0, 0, 0];
    const a = this.pts[0];
    const b = this.pts[this.pts.length - 1];
    const dt = b.t - a.t;
    return capLength([(b.p[0] - a.p[0]) / dt, (b.p[1] - a.p[1]) / dt, (b.p[2] - a.p[2]) / dt], PADDLE_MAX_SPEED);
  }

  reset(): void {
    this.pts.length = 0;
  }
}

// --- Phone -----------------------------------------------------------------------------------

/**
 * A DeviceOrientationEvent's alpha, beta, gamma (degrees) as a quaternion from the device frame
 * (x right, y toward the top of the screen, z out of the screen) to the earth frame (x east,
 * y north, z up): intrinsic Z-X'-Y'' rotations, as the W3C spec defines them.
 */
export function deviceEulerToQuat(alpha: number, beta: number, gamma: number): Quat {
  const a = (alpha * DEG) / 2;
  const b = (beta * DEG) / 2;
  const g = (gamma * DEG) / 2;
  const qz: Quat = [0, 0, Math.sin(a), Math.cos(a)];
  const qx: Quat = [Math.sin(b), 0, 0, Math.cos(b)];
  const qy: Quat = [0, Math.sin(g), 0, Math.cos(g)];
  return quatNormalize(quatMul(quatMul(qz, qx), qy));
}

/**
 * How the phone has turned since calibration: `yaw` to the player's right and `pitch` up, in
 * radians, of the back of the phone (the hitting face). The player holds the phone upright like a
 * paddle, screen toward them, and taps calibrate; that pose is yaw 0, pitch 0 whatever way they
 * face, so only the turn relative to it counts.
 */
export function phoneTurn(q: Quat, calib: Quat): { yaw: number; pitch: number } {
  const r = quatMul(quatConj(quatNormalize(calib)), quatNormalize(q));
  const back = quatRotate(r, [0, 0, -1]);
  return { yaw: Math.atan2(back[0], -back[2]), pitch: Math.asin(clamp(back[1], -1, 1)) };
}

/**
 * A paddle pose from a phone: turning left and right moves the paddle sideways and turns its
 * face; tilting changes its height and lifts the face. `rate` is DeviceMotion `rotationRate`
 * (degrees per second, any axis order: only its size is used) and gives the swing speed.
 */
export function phonePose(seat: Seat, q: Quat, calib: Quat, rate: Vec3 = [0, 0, 0]): PaddlePose {
  const f = facing(seat);
  const { yaw, pitch } = phoneTurn(q, calib);
  const spin = Math.sqrt(rate[0] * rate[0] + rate[1] * rate[1] + rate[2] * rate[2]) * DEG;
  const speed = Math.min(spin * PHONE_ARM, PADDLE_MAX_SPEED);
  const p: Vec3 = [
    lungeX(seat, speed),
    clamp(1.05 + pitch * 0.4, BOX_MIN_Y, BOX_MAX_Y),
    f * clamp(yaw * PHONE_LATERAL_PER_RAD, -BOX_HALF_Z, BOX_HALF_Z),
  ];
  const n = faceNormal(
    seat,
    clamp(yaw * PHONE_FACE_SHARE, -MAX_YAW, MAX_YAW),
    BASE_PITCH + clamp(pitch * PHONE_FACE_SHARE, -MAX_PITCH, MAX_PITCH),
  );
  return { p, n, v: [n[0] * speed, n[1] * speed, n[2] * speed] };
}
