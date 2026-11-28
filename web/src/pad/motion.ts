// The phone as a dart: where it points, from DeviceOrientation (the back of the phone is the dart),
// and its motion for the flick. Pointing is worked out from the whole rotation, so it holds up
// however the phone is held (upright, tipped back) without the gimbal jumps of reading gamma alone.
// Pure, except `askMotion`.

/** Degrees of turn for 0.2 m of aim on the board. */
export const POINT_RANGE = 16;
const AIM_LIMIT = 0.25;

export type Pointing = { yaw: number; pitch: number };

const rad = Math.PI / 180;

/**
 * Where the back of the phone points, in degrees: yaw (turning right is +) and pitch (up is +).
 * DeviceOrientation is Z-X'-Y'' (alpha, beta, gamma); the back is -z in the phone's frame.
 */
export function pointing(alpha: number, beta: number, gamma: number): Pointing {
  const ca = Math.cos(alpha * rad);
  const sa = Math.sin(alpha * rad);
  const cb = Math.cos(beta * rad);
  const sb = Math.sin(beta * rad);
  const cg = Math.cos(gamma * rad);
  const sg = Math.sin(gamma * rad);
  const dx = -ca * sg - sa * sb * cg;
  const dy = -sa * sg + ca * sb * cg;
  const dz = -cb * cg;
  // Alpha grows turning left (counter-clockwise from above), so yaw is its negative sense.
  const yaw = Math.atan2(dx, dy) / rad;
  const pitch = Math.asin(Math.max(-1, Math.min(1, dz))) / rad;
  return { yaw, pitch };
}

const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Aim on the board (metres from the bull) for a pointing, relative to the calibrated centre. */
export function aimFrom(p: Pointing, centre: Pointing): [number, number] {
  const x = (wrap(p.yaw - centre.yaw) / POINT_RANGE) * 0.2;
  const y = ((p.pitch - centre.pitch) / POINT_RANGE) * 0.2;
  return [Math.round(clamp(x, -AIM_LIMIT, AIM_LIMIT) * 1000) / 1000, Math.round(clamp(y, -AIM_LIMIT, AIM_LIMIT) * 1000) / 1000];
}

/**
 * Acceleration without gravity: the browser's, or, where only the with-gravity reading comes (some
 * Android phones), that reading less a slow average of it.
 */
export class Linear {
  private g: [number, number, number] | null = null;
  read(e: DeviceMotionEvent): [number, number, number] | null {
    const a = e.acceleration;
    if (a && a.x !== null && a.y !== null && a.z !== null) return [a.x, a.y, a.z];
    const w = e.accelerationIncludingGravity;
    if (!w || w.x === null || w.y === null || w.z === null) return null;
    const raw: [number, number, number] = [w.x, w.y, w.z];
    if (!this.g) this.g = raw;
    else for (let i = 0; i < 3; i++) this.g[i] = this.g[i] * 0.9 + raw[i] * 0.1;
    return [raw[0] - this.g[0], raw[1] - this.g[1], raw[2] - this.g[2]];
  }
}

type PermissionApi = { requestPermission?: () => Promise<"granted" | "denied"> };

/** Asks for motion and orientation (iOS needs a tap and HTTPS). False when they cannot be had. */
export async function askMotion(): Promise<boolean> {
  if (typeof DeviceMotionEvent === "undefined" || !window.isSecureContext) return false;
  try {
    const m = (DeviceMotionEvent as unknown as PermissionApi).requestPermission;
    const o = typeof DeviceOrientationEvent !== "undefined" ? (DeviceOrientationEvent as unknown as PermissionApi).requestPermission : undefined;
    if (m) {
      const [a, b] = await Promise.all([m.call(DeviceMotionEvent), o ? o.call(DeviceOrientationEvent) : Promise.resolve("granted" as const)]);
      return a === "granted" && b === "granted";
    }
    return true;
  } catch {
    return false;
  }
}
