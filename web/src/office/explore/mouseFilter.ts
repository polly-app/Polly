// Mouse look deltas without the cursor warps, and a light smoothing filter. Pure.
//
// In the Mac app the hidden cursor is moved back to the middle of the view (a Cursor_Warp) when
// it drifts toward an edge. WebKit reports the next pointer event's movement from the cursor
// position, so that one event carries the warp's jump on top of the hand's motion. The app tells
// the page each warp's offset (`office.recenterMouse` with `warp: {dx, dy}`), and the filter
// takes exactly that offset out of the event that carries it: the hand's motion in the same
// event still counts, and no event is dropped.
//
// The notice and the jumped event can arrive in either order, so the filter matches them both
// ways: a notice waits for the event that carries it, and a large event waits briefly for its
// notice (then the offset comes back as a correction). Under pointer lock in a plain browser no
// warps happen and the filter passes every delta through unchanged.

export type MouseState = {
  /** A warp the page was told about whose jump has not shown up in a delta yet. */
  warpX: number;
  warpY: number;
  warpAt: number;
  /** The last delta that looked like a warp's jump, in case its notice is still on the way. */
  suspectX: number;
  suspectY: number;
  suspectAt: number;
  /** Motion received but not yet applied (the smoothing reservoir), pixels. */
  smoothX: number;
  smoothY: number;
};

export type MouseEvent2 = { dx: number; dy: number; warp?: { dx: number; dy: number } };

export const initialMouse = (): MouseState => ({
  warpX: 0,
  warpY: 0,
  warpAt: -Infinity,
  suspectX: 0,
  suspectY: 0,
  suspectAt: -Infinity,
  smoothX: 0,
  smoothY: 0,
});

/** Seconds a notice and its jumped event may be apart. */
export const WARP_MATCH_TIME = 0.25;
/** A delta smaller than this (pixels) never counts as a warp's jump. */
const MIN_JUMP = 24;
/**
 * Default smoothing time constant, seconds: 95% of a step after 3 tau = 48 ms. (The design's
 * 16.7 ms gives 3 tau = 50.1 ms, just past the 50 ms requirement.)
 */
export const LOOK_TAU = 0.016;

/** True when delta (dx, dy) contains most of warp (wx, wy): it moved at least half the warp's length along it. */
function carries(dx: number, dy: number, wx: number, wy: number): boolean {
  const w2 = wx * wx + wy * wy;
  return w2 > 0 && dx * dx + dy * dy >= MIN_JUMP * MIN_JUMP && dx * wx + dy * wy > w2 / 2;
}

/**
 * The page was told that the cursor was warped by (wx, wy) pixels. If the jumped event already
 * went through (it beat the notice), returns the offset to take back as a correction.
 */
export function noteWarp(s: MouseState, wx: number, wy: number, now: number): { state: MouseState; correctX: number; correctY: number } {
  if (wx === 0 && wy === 0) return { state: s, correctX: 0, correctY: 0 };
  if (now - s.suspectAt <= WARP_MATCH_TIME && carries(s.suspectX, s.suspectY, wx, wy)) {
    return { state: { ...s, suspectAt: -Infinity, suspectX: 0, suspectY: 0 }, correctX: -wx, correctY: -wy };
  }
  // A notice still waiting from an earlier warp has missed its event: drop it.
  return { state: { ...s, warpX: wx, warpY: wy, warpAt: now }, correctX: 0, correctY: 0 };
}

/**
 * The user's motion in one pointer event: the event's delta minus the warp it carries, if any.
 * Every event yields its user motion; none is dropped.
 */
export function filterDelta(s: MouseState, e: MouseEvent2, now = 0): { state: MouseState; userDx: number; userDy: number } {
  if (e.warp) return { state: s, userDx: e.dx - e.warp.dx, userDy: e.dy - e.warp.dy };
  let state = s;
  if (state.warpAt > -Infinity && now - state.warpAt > WARP_MATCH_TIME) state = { ...state, warpX: 0, warpY: 0, warpAt: -Infinity };
  if (state.warpAt > -Infinity && carries(e.dx, e.dy, state.warpX, state.warpY)) {
    const userDx = e.dx - state.warpX;
    const userDy = e.dy - state.warpY;
    return { state: { ...state, warpX: 0, warpY: 0, warpAt: -Infinity }, userDx, userDy };
  }
  // Remember the largest recent jump-sized event, in case its notice is still on the way.
  const size = e.dx * e.dx + e.dy * e.dy;
  const fresh = now - state.suspectAt <= WARP_MATCH_TIME;
  if (size >= MIN_JUMP * MIN_JUMP && (!fresh || size >= state.suspectX * state.suspectX + state.suspectY * state.suspectY)) {
    state = { ...state, suspectX: e.dx, suspectY: e.dy, suspectAt: now };
  }
  return { state, userDx: e.dx, userDy: e.dy };
}

/**
 * Light smoothing for mouse look. Motion goes into a reservoir and leaves it exponentially with
 * time constant `tau`: a step input is 95% applied after 3 tau, and everything put in comes out
 * (the outputs plus what is left in the reservoir always equal the inputs).
 */
export function smooth(s: MouseState, userDx: number, userDy: number, dt: number, tau = LOOK_TAU): { state: MouseState; outDx: number; outDy: number } {
  const px = s.smoothX + userDx;
  const py = s.smoothY + userDy;
  const k = tau <= 0 ? 1 : 1 - Math.exp(-Math.max(dt, 0) / tau);
  let outDx = px * k;
  let outDy = py * k;
  let restX = px - outDx;
  let restY = py - outDy;
  // Flush a negligible tail so the camera comes fully to rest.
  if (Math.abs(restX) < 0.01 && Math.abs(restY) < 0.01) {
    outDx = px;
    outDy = py;
    restX = 0;
    restY = 0;
  }
  return { state: { ...s, smoothX: restX, smoothY: restY }, outDx, outDy };
}
