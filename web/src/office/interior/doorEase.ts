// Easing of the lift doors and of the ride camera. Pure: no React, Three.js or DOM imports.
//
// Both use smootherstep, 6u^5 - 15u^4 + 10u^3: zero speed and zero acceleration at both ends, so a
// door leaf starts and stops softly and the camera blend has a continuous position and speed.

/** Smootherstep of u, clamped to 0..1. */
export function smootherstep(u: number): number {
  const t = Number.isFinite(u) ? Math.min(Math.max(u, 0), 1) : 0;
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Derivative of smootherstep with respect to u (0 outside 0..1). */
export function smootherstepSpeed(u: number): number {
  if (!(u > 0 && u < 1)) return 0;
  return 30 * u * u * (u - 1) * (u - 1);
}

/** How far a door leaf has slid `t` seconds into a motion of `duration` seconds over `openWidth`. */
export function doorOffset(t: number, duration: number, openWidth: number): number {
  if (!(duration > 0)) return t > 0 ? openWidth : 0;
  return openWidth * smootherstep(t / duration);
}

/** The leaf's speed (metres per second) at `t`: zero at the start and at the end. */
export function doorSpeed(t: number, duration: number, openWidth: number): number {
  if (!(duration > 0)) return 0;
  return (openWidth / duration) * smootherstepSpeed(t / duration);
}

/**
 * The eased opening of a door (0 closed to 1 open) from the linear opening that `rideSample`
 * gives. The linear value runs at a constant rate through each phase, so easing it is the same as
 * `doorOffset` over that phase.
 */
export const easedDoor = (linear: number): number => smootherstep(linear);
