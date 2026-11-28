// Turning a phone's motion, or a mouse pull-and-push, into a dart throw: aim (metres on the board),
// power (0..1, 0.62 clean) and wobble (0..1). Pure: the pad page feeds it DeviceMotion samples, the
// office page pointer events.

import { AIM_LIMIT, CLEAN_POWER } from "./board";

export type Calib = { beta: number; gamma: number };
export type MotionSample = { t: number; ax: number; ay: number; az: number; beta: number; gamma: number };
export type Throw = { power: number; wobble: number };

/** Degrees of tilt for 0.2 m of aim. */
export const TILT_RANGE = 20;
/**
 * The forward acceleration (m/s^2) a flick must pass, and the window it must rise in. A firm wrist
 * flick on a phone peaks around 20 to 35 m/s^2; a clean throw (power 0.62) is about 26.
 */
export const FLICK_MIN = 10;
export const FLICK_WINDOW_MS = 250;
/** Forward peak that gives full power. */
export const FLICK_MAX = 36;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Tilt (DeviceOrientation beta and gamma, degrees) to an aim point, relative to the calibration. */
export function tiltToAim(beta: number, gamma: number, calib: Calib): [number, number] {
  const x = ((gamma - calib.gamma) / TILT_RANGE) * 0.2;
  const y = ((beta - calib.beta) / TILT_RANGE) * 0.2;
  return [Math.round(clamp(x, -AIM_LIMIT, AIM_LIMIT) * 1000) / 1000, Math.round(clamp(y, -AIM_LIMIT, AIM_LIMIT) * 1000) / 1000];
}

/** Acceleration along the throw: out of the back of the phone (held facing you) or out of its top. */
const forward = (m: MotionSample) => Math.max(-m.az, m.ay);

/**
 * A forward flick in the samples (oldest first, acceleration without gravity): a peak over
 * `FLICK_MIN` that rose within `FLICK_WINDOW_MS`. Power from the peak, so a firm, quick push is a
 * clean throw; wobble from sideways motion and twist at release. Null when there is no flick.
 */
export function readFlick(samples: readonly MotionSample[]): Throw | null {
  if (samples.length < 2) return null;
  let peak = -Infinity;
  let at = -1;
  for (let i = 0; i < samples.length; i++) {
    const f = forward(samples[i]);
    if (f > peak) {
      peak = f;
      at = i;
    }
  }
  if (peak < FLICK_MIN) return null;
  const tPeak = samples[at].t;
  // It must have risen from rest-ish within the window.
  let rose = false;
  for (let i = at; i >= 0 && tPeak - samples[i].t <= FLICK_WINDOW_MS; i--) if (forward(samples[i]) < FLICK_MIN / 3) rose = true;
  if (!rose) return null;
  const w = samples.filter((m) => Math.abs(m.t - tPeak) <= 80);
  let side = 0;
  let gMin = Infinity;
  let gMax = -Infinity;
  for (const m of w) {
    side = Math.max(side, Math.abs(m.ax));
    gMin = Math.min(gMin, m.gamma);
    gMax = Math.max(gMax, m.gamma);
  }
  const power = clamp((peak - FLICK_MIN) / (FLICK_MAX - FLICK_MIN), 0, 1);
  const wobble = clamp((side / peak) * 1.2 + (gMax - gMin) / 40, 0, 1);
  return { power: Math.round(power * 1000) / 1000, wobble: Math.round(wobble * 1000) / 1000 };
}

/** Mouse: press, pull down at least this far, then push up. */
export const PULL_MIN_PX = 30;
/** Push speeds (px/ms) for power 0 and 1. */
export const PUSH_SLOW = 0.4;
export const PUSH_FAST = 3;

/**
 * The mouse fallback: points from press to release (screen y down). Pull down at least
 * `PULL_MIN_PX`, then push up fast: the push speed (last 80 ms) is power, sideways drift is
 * wobble. Null when it was not a pull and push.
 */
export function readPullPush(points: readonly { t: number; x: number; y: number }[]): Throw | null {
  if (points.length < 3) return null;
  let low = 0;
  for (let i = 1; i < points.length; i++) if (points[i].y > points[low].y) low = i;
  const start = points[0];
  const bottom = points[low];
  const end = points[points.length - 1];
  if (bottom.y - start.y < PULL_MIN_PX || bottom.y - end.y < PULL_MIN_PX / 2 || low === points.length - 1) return null;
  let from = low;
  while (from < points.length - 1 && end.t - points[from].t > 80) from++;
  const a = points[Math.max(low, Math.min(from, points.length - 2))];
  const dt = Math.max(1, end.t - a.t);
  const speed = (a.y - end.y) / dt;
  if (speed <= 0) return null;
  const power = clamp((speed - PUSH_SLOW) / (PUSH_FAST - PUSH_SLOW), 0, 1);
  const rise = Math.max(1, bottom.y - end.y);
  const wobble = clamp((Math.abs(end.x - bottom.x) / rise) * 1.5, 0, 1);
  return { power: Math.round(power * 1000) / 1000, wobble: Math.round(wobble * 1000) / 1000 };
}

/** The push speed (px/ms) that gives a clean throw, for hints. */
export const CLEAN_PUSH = PUSH_SLOW + CLEAN_POWER * (PUSH_FAST - PUSH_SLOW);
