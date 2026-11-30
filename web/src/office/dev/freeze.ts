// freeze / unfreeze: hold the office canvas's time still for repeatable pictures, while it keeps
// drawing (a picture needs frames).
//
// How the office keeps time: react-three-fiber's loop takes each frame's delta from the root's
// THREE.Clock (`clock.getDelta()`) and hands it to every useFrame; animation mixers, the player,
// agents walking, doors and rides step by that delta, and shader bobbing reads
// `clock.elapsedTime`. So the cheapest reliable freeze is the clock: its getDelta returns 0 (an
// own property shadowing the prototype's), and elapsedTime holds a fixed value. movement.ts and
// ridePhysics.ts already treat a zero delta as "no step".
//
// Not frozen: anything timed by performance.now() or Date.now() (the cull system's timers, label
// fades, multiplayer interpolation, the tablet zoom), setTimeout and setInterval work (backend
// events, agent state), CSS and DOM animations, video textures. Anything that sums deltas into its
// own time (animation mixers, tree and water sway uniforms, the sky's drift, agents walking) holds
// still but is not reset, so two freezes taken minutes apart differ there (a baseline diff shows
// it as swaying foliage).

import type { Clock } from "three";
import { officeState } from "./sceneInfo";

export const NOT_FROZEN = [
  "performance.now/Date.now timers (cull, label fades, peer interpolation)",
  "setTimeout/setInterval work and backend events",
  "CSS and DOM animations",
  "video textures",
  "state summed from deltas (mixers, tree and water sway, sky drift, walking agents) holds but is not reset, so two freezes far apart differ there",
];

let frozen: { clock: Clock; elapsed: number } | null = null;

export type FreezeResult = { frozen: boolean; time: number; notFrozen?: string[] };

/** Holds the clock; `time` sets elapsedTime (seconds) so time-based motion lands the same each shot. */
export function freeze(opts: { time?: number } = {}): FreezeResult {
  const { clock } = officeState();
  if (!frozen || frozen.clock !== clock) {
    if (frozen) unfreeze();
    clock.getElapsedTime(); // bring elapsedTime up to now before holding it
    frozen = { clock, elapsed: clock.elapsedTime };
    (clock as Clock & { getDelta: () => number }).getDelta = () => 0;
  }
  if (typeof opts.time === "number" && Number.isFinite(opts.time)) clock.elapsedTime = opts.time;
  return { frozen: true, time: Math.round(clock.elapsedTime * 1000) / 1000, notFrozen: NOT_FROZEN };
}

/** Lets time run again from where it was frozen (no jump: the time spent frozen is skipped). */
export function unfreeze(): FreezeResult {
  if (!frozen) return { frozen: false, time: officeRootTime() };
  const { clock, elapsed } = frozen;
  delete (clock as Partial<Clock>).getDelta;
  clock.elapsedTime = elapsed;
  clock.oldTime = performance.now();
  frozen = null;
  return { frozen: false, time: Math.round(elapsed * 1000) / 1000 };
}

export const isFrozen = (): boolean => frozen !== null;

function officeRootTime(): number {
  try {
    return Math.round(officeState().clock.elapsedTime * 1000) / 1000;
  } catch {
    return 0;
  }
}
