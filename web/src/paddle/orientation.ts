// The phone's motion sensors as a paddle.
//
// - iOS Safari asks for DeviceOrientation and DeviceMotion permission only from a tap, and only
//   over HTTPS: `requestSensors` must run inside the "Tap to connect" handler. Android Chrome has
//   no permission call; the events just fire (over HTTPS).
// - Each reading becomes a quaternion (`deviceEulerToQuat`, the W3C Z-X'-Y'' angles). The phone
//   sends its turn relative to the calibration pose, so the server needs no calibration state.
// - Sends at most 30 Hz, and only when the phone turned or its spin changed past a small amount.

import { tt } from "../shared/net/games";
import { quatConj, quatMul, type Quat, type Vec3 } from "../shared/net/games/vec";

export const SEND_MS = 1000 / 30;
/** Turn (radians) and spin change (deg/s) below which nothing is sent. */
export const TURN_EPS = 0.008;
export const RATE_EPS = 12;

export type Reading = { q: Quat; rate: Vec3 };
export type SensorResult = "granted" | "denied" | "unsupported" | "insecure";

type PermissionApi = { requestPermission?: () => Promise<"granted" | "denied"> };

/** True when this browser wants a tap before giving sensor data (iOS 13+). */
export const needsPermission = (): boolean =>
  typeof DeviceOrientationEvent !== "undefined" && typeof (DeviceOrientationEvent as unknown as PermissionApi).requestPermission === "function";

/** Asks for the sensors; call from a tap handler. */
export async function requestSensors(): Promise<SensorResult> {
  if (!window.isSecureContext) return "insecure";
  if (typeof DeviceOrientationEvent === "undefined") return "unsupported";
  try {
    const o = (DeviceOrientationEvent as unknown as PermissionApi).requestPermission;
    const m = typeof DeviceMotionEvent !== "undefined" ? (DeviceMotionEvent as unknown as PermissionApi).requestPermission : undefined;
    if (o) {
      const [a, b] = await Promise.all([o.call(DeviceOrientationEvent), m ? m.call(DeviceMotionEvent) : Promise.resolve("granted" as const)]);
      return a === "granted" && b === "granted" ? "granted" : "denied";
    }
    return "granted";
  } catch {
    return "denied";
  }
}

/** Listens to the sensors; `onReading` gets each orientation with the newest spin. Returns stop. */
export function listen(onReading: (r: Reading) => void): () => void {
  let rate: Vec3 = [0, 0, 0];
  const motion = (e: DeviceMotionEvent) => {
    const r = e.rotationRate;
    rate = r ? [r.alpha ?? 0, r.beta ?? 0, r.gamma ?? 0] : [0, 0, 0];
  };
  const orient = (e: DeviceOrientationEvent) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    onReading({ q: tt.deviceEulerToQuat(e.alpha, e.beta, e.gamma), rate });
  };
  window.addEventListener("devicemotion", motion);
  window.addEventListener("deviceorientation", orient);
  return () => {
    window.removeEventListener("devicemotion", motion);
    window.removeEventListener("deviceorientation", orient);
  };
}

/** The reading's turn relative to the calibration pose. */
export const relative = (q: Quat, calib: Quat): Quat => quatMul(quatConj(calib), q);

/** The angle (radians) between two orientations. */
export function turnBetween(a: Quat, b: Quat): number {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, d));
}

/** Whether a reading goes out now: at most every SEND_MS, only when it changed. */
export function shouldSend(last: { r: Reading; at: number } | null, r: Reading, now: number): boolean {
  if (!last) return true;
  if (now - last.at < SEND_MS) return false;
  const spin = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
  return turnBetween(last.r.q, r.q) > TURN_EPS || Math.abs(spin(last.r.rate) - spin(r.rate)) > RATE_EPS;
}
