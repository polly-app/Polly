// The lift ride, as a pure timeline. A ride lasts 3.0 s: the doors close from 0 to 0.5 s, the
// counter ticks while the cabin travels from 0.5 to 2.5 s, and the doors open from 2.5 to 3.0 s.
//
// The counter steps along a *path*: the list of levels the counter shows after the start level,
// in order. For the full tablet list `[top .. 1, 0]` that is `from +- 1, ..., to`, as in a plain
// lift. With the Amenity floor (26) and the CEO office (27) in the list, levels are not
// contiguous, so the path is built from the entries of the list, not from the numbers in between.
//
// The ride camera blends into its rig while the doors close and back out while they open, along a
// smootherstep of the ride time (continuous position and speed); see `rideCameraWeight`.
//
// No React, Three.js or DOM imports.

import { smootherstep } from "./doorEase";

export const RIDE = { duration: 3.0, close: 0.5, travelEnd: 2.5 } as const;

/**
 * The levels the counter shows after `from`, ending at `to`: the entries strictly between them in
 * the direction of travel, then `to`. `entryLevels` is the list as it was when the ride started.
 * An empty list when `from === to`. `rank` orders levels bottom to top (the HQ's floors past 27
 * are below its named floors: see `levelRank`); by default the level itself.
 */
export function ridePath(entryLevels: readonly number[], from: number, to: number, rank: (level: number) => number = (l) => l): number[] {
  if (from === to) return [];
  const lo = Math.min(rank(from), rank(to));
  const hi = Math.max(rank(from), rank(to));
  const between = [...new Set(entryLevels)].filter((l) => rank(l) > lo && rank(l) < hi).sort((a, b) => rank(a) - rank(b));
  if (rank(to) < rank(from)) between.reverse();
  return [...between, to];
}

/** Times of the counter ticks: `steps` values, evenly spaced inside (0.5 s, 2.5 s). */
export const tickTimes = (steps: number): number[] =>
  Array.from({ length: Math.max(0, Math.floor(steps)) }, (_, i) => RIDE.close + ((RIDE.travelEnd - RIDE.close) * (i + 0.5)) / steps);

export type RideSample = {
  phase: "closing" | "travel" | "opening" | "done";
  /** 0 closed .. 1 open. */
  door: number;
  /** The level the counter shows. */
  counter: number;
  /** Ticks passed so far. */
  ticks: number;
};

/**
 * The state of a ride at clock time `t` (clamped to 0..3 s). With `reduceMotion` the door is
 * either closed (before 2.5 s) or open, with no movement between; phases and ticks are unchanged.
 */
export function rideSample(from: number, path: readonly number[], t: number, reduceMotion: boolean): RideSample {
  const time = Number.isFinite(t) ? Math.min(Math.max(t, 0), RIDE.duration) : 0;
  const phase: RideSample["phase"] =
    time < RIDE.close ? "closing" : time < RIDE.travelEnd ? "travel" : time < RIDE.duration ? "opening" : "done";
  let door: number;
  if (reduceMotion) door = time < RIDE.travelEnd ? 0 : 1;
  else if (phase === "closing") door = 1 - time / RIDE.close;
  else if (phase === "travel") door = 0;
  else if (phase === "opening") door = (time - RIDE.travelEnd) / (RIDE.duration - RIDE.travelEnd);
  else door = 1;
  const ticks = tickTimes(path.length).filter((tick) => time >= tick).length;
  return { phase, door, counter: ticks === 0 ? from : path[ticks - 1], ticks };
}

/**
 * Advances the ride clock by `dt`. While the destination floor is not `ready` the clock holds at
 * 2.5 s, with the doors closed, so nobody sees a floor that is still loading.
 */
export function rideAdvance(t: number, dt: number, ready: boolean): number {
  const cap = ready ? RIDE.duration : RIDE.travelEnd;
  const next = t + Math.max(dt, 0);
  return Math.max(t, Math.min(next, cap));
}

/**
 * How far the camera has blended toward the ride rig (0 the interior settings, 1 the ride rig) at
 * ride time `t`: in over the closing phase, held through the travel (and through any hold at
 * 2.5 s), out over the opening phase. With `reduceMotion` it switches at once: 1 until the doors
 * open at 2.5 s, then 0. `RIDE` and its phase times are unchanged.
 */
export function rideCameraWeight(t: number, reduceMotion: boolean): number {
  const time = Number.isFinite(t) ? Math.min(Math.max(t, 0), RIDE.duration) : 0;
  if (reduceMotion) return time < RIDE.travelEnd ? 1 : 0;
  if (time < RIDE.close) return smootherstep(time / RIDE.close);
  if (time < RIDE.travelEnd) return 1;
  return 1 - smootherstep((time - RIDE.travelEnd) / (RIDE.duration - RIDE.travelEnd));
}
