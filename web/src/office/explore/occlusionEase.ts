// How far the follow camera sits from its pivot when something is in the way. Pure: a function
// of the ray result, the frame time and the previous state, so property tests can drive it.
//
// An Obstruction_Event starts when the clear distance drops below the camera's distance. The
// camera then eases in with a critically damped spring that settles on the clear distance within
// IN_TIME, and its distance never grows while the event lasts. Once nothing has been in the way
// for CLEAR_HOLD, the event ends and the camera eases back out along a smootherstep over
// OUT_TIME. A hard limit (the near plane must stay in front of the surface) caps the distance at
// all times, so the camera never shows the inside of a wall while it is easing.

export type OcclusionConfig = {
  /** Where the camera sits with nothing in the way (the rig distance). */
  defaultDistance: number;
  /** Seconds to settle on the clear distance after it drops. */
  inTime: number;
  /** Seconds to ease back out to `defaultDistance` once the event ends. */
  outTime: number;
  /** Seconds the ray must stay clear before the event ends (so a gap between chairs doesn't bounce the camera). */
  clearHold: number;
};

export const OCCLUSION: Omit<OcclusionConfig, "defaultDistance"> = { inTime: 0.15, outTime: 0.6, clearHold: 0.25 };

/**
 * One frame's ray result. `distance`: how far the camera may sit (nearest blocking hit minus the
 * near-plane margin). `limit`: the farthest it may sit right now without its near plane passing
 * through the surface (defaults to no limit).
 */
export type OcclusionHit = { distance: number; limit?: number };

export type OcclusionState = {
  distance: number;
  /** Distance change per second. */
  velocity: number;
  obstructed: boolean;
  /** Seconds the ray has been clear during the current event. */
  clearFor: number;
  /** Seconds since the clear distance last dropped (the ease-in clock). */
  easeT: number;
  /** The clear distance the ease-in is heading for. */
  goal: number;
  /** Where the ease-out started and how far through it is, seconds. */
  outFrom: number;
  outT: number;
};

export function initialOcclusion(distance: number): OcclusionState {
  return { distance, velocity: 0, obstructed: false, clearFor: 0, easeT: 0, goal: distance, outFrom: distance, outT: Infinity };
}

/**
 * Spring rate: a critically damped spring from rest covers 99% of the way after 6.64 / omega
 * seconds, so it settles within `inTime`; the last 1% is closed at `inTime` (a few millimetres).
 */
const SETTLE = 6.64;
/** Distances closer than this count as equal. */
const EPS = 1e-4;

const smootherstep = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);
const smootherstepSlope = (u: number) => 30 * u * u * (u - 1) * (u - 1);

/** Advances the camera distance by one frame. */
export function stepOcclusion(s: OcclusionState, hit: OcclusionHit | null, rawDt: number, cfg: OcclusionConfig): OcclusionState {
  const dt = Math.max(rawDt, 0);
  const D = Math.max(cfg.defaultDistance, 0);
  const goal = hit ? Math.min(Math.max(hit.distance, 0), D) : D;
  const limit = hit?.limit ?? Infinity;
  const blocking = hit !== null && goal < D - EPS;
  const n: OcclusionState = { ...s };

  if (!n.obstructed && blocking && goal < n.distance - EPS) {
    // An Obstruction_Event starts. Whatever the camera was doing (easing out), it now only comes in.
    n.obstructed = true;
    n.clearFor = 0;
    n.easeT = 0;
    n.goal = goal;
    n.velocity = Math.min(n.velocity, 0);
  }

  if (n.obstructed) {
    if (blocking) {
      n.clearFor = 0;
      if (goal < n.goal - EPS) n.easeT = 0; // a new, nearer surface: ease toward it from here
      n.goal = goal;
      n.easeT += dt;
    } else {
      n.clearFor += dt;
      n.easeT += dt;
    }
    if (n.clearFor >= cfg.clearHold) {
      n.obstructed = false;
      n.outFrom = n.distance;
      n.outT = 0;
      n.velocity = 0;
    } else {
      const target = n.goal;
      const before = n.distance;
      if (target < before) {
        const omega = SETTLE / Math.max(cfg.inTime, 1e-3);
        const x = before - target;
        const v = n.velocity;
        const e = Math.exp(-omega * dt);
        const k = v + omega * x;
        let nx = (x + k * dt) * e;
        let nv = (v - omega * k * dt) * e;
        if (n.easeT >= cfg.inTime) {
          nx = 0;
          nv = 0;
        }
        n.distance = Math.min(before, target + Math.max(nx, 0));
        n.velocity = Math.min(nv, 0);
      } else {
        // The surface moved away (or the ray is clear for a moment): hold, never back out mid-event.
        n.velocity = 0;
      }
    }
  }

  if (!n.obstructed) {
    // Easing out (or settled): toward the default distance, never past what the ray allows.
    n.outT += dt;
    if (n.outT < cfg.outTime) {
      const u = n.outT / cfg.outTime;
      const from = Math.min(n.outFrom, D);
      n.distance = from + (D - from) * smootherstep(u);
      n.velocity = ((D - from) * smootherstepSlope(u)) / cfg.outTime;
    } else {
      n.distance = D;
      n.velocity = 0;
    }
    if (n.distance > goal) {
      n.distance = goal;
      n.velocity = 0;
    }
  }

  // Never beyond the rig distance (it changes smoothly between outdoors, inside and the lift).
  if (n.distance > D) n.distance = D;
  // The near plane stays on the player's side of the surface, whatever the easing wants.
  if (n.distance > limit) {
    n.distance = Math.max(limit, 0);
    // The clamp was the move: ease on from here at rest, not with the speed the spring had
    // built up toward a target it could not reach this frame.
    n.velocity = 0;
  }
  return n;
}

/** Top below this (metres above the floor): the camera looks over it. */
export const OCCLUDER_MIN_TOP = 1.2;
/** Largest horizontal extent below this: too small to block the view for long. */
export const OCCLUDER_MIN_EXTENT = 0.3;

/**
 * True when an object should push the camera in. Interior objects that are low (chairs, low
 * tables, sofas) or small (stools, small plants) do not; everything outdoors does.
 */
export function isCameraOccluder(o: { top: number; extentX: number; extentZ: number; interior: boolean }): boolean {
  if (!o.interior) return true;
  return o.top >= OCCLUDER_MIN_TOP && Math.max(o.extentX, o.extentZ) >= OCCLUDER_MIN_EXTENT;
}
