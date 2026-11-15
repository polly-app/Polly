// Whether the player is inside the HQ, on which level, at which layout seed, and the state of the
// lift: the tablet and the ride in progress.
//
// Two views of the same state: `interiorStore` for React (subscribe, `useInterior`) and the
// mutable `interiorSession` for per-frame code, which reads it without allocating. The seed is
// not persisted: every session starts at the default.
//
// This file never imports `explore/mode.ts` (the mode store reads `interiorSession` instead).

import { useSyncExternalStore } from "react";
import { amenityStore } from "./amenityStore";
import { amenityListed } from "./amenity";
import { HQ_SEED_DEFAULT } from "./dimensions";
import { ridePath } from "./ride";
import { clampSeed } from "./seed";
import { AMENITY_LEVEL, CEO_LEVEL } from "./specialFloors";
import { entryLevels } from "./tabletEntries";
import { INITIAL_TABLET, tabletReduce, type TabletEvent, type TabletState } from "./tabletState";

export type CameraTarget = "outdoor" | "interior" | "ride";

/** A ride in progress: where it started, where it ends, and the levels the counter shows. */
export type RideInfo = { from: number; to: number; path: number[] };

export type InteriorState = {
  active: boolean;
  /** 0 is the lobby; office floors are 1 to 25, then the Amenity floor (26) and the CEO office (27). */
  level: number;
  seed: number;
  ride: RideInfo | null;
  /**
   * True while the Dollhouse is active (the world view inside the HQ). It mirrors a value that the
   * runtime derives from the mode store, so this file never has to import `explore/mode.ts`.
   */
  dollhouse: boolean;
  tablet: TabletState;
  /** Levels whose floor has finished mounting (and loading). Reset when a level is mounted. */
  ready: Record<number, boolean>;
  /** The highest office floor listed in the tablet. */
  top: number;
  /** Office floors that show a New badge. */
  newFloors: number[];
};

/**
 * The highest office floor until desks are assigned: the desk store is not built yet, so every
 * floor from 1 to this one is listed and mounted as an empty shell.
 */
export const PLACEHOLDER_TOP = 5;

/** What the per-frame code reads. Mutated only by the store's actions. */
export const interiorSession = {
  active: false,
  level: 0,
  seed: HQ_SEED_DEFAULT,
  cameraTarget: "outdoor" as CameraTarget,
  /** True while a ride runs. */
  ride: false,
  /** True while the Dollhouse is active. */
  dollhouse: false,
  /** The lift doors, 0 closed to 1 open, and the level the counter shows. Driven by the runtime. */
  door: 1,
  counter: 0,
  /** Ticks passed in the current ride, and the direction of travel (1 up, -1 down, 0 at rest). */
  ticks: 0,
  direction: 0 as -1 | 0 | 1,
};

const initial = (seed: number): InteriorState => ({
  active: false,
  level: 0,
  seed,
  ride: null,
  dollhouse: false,
  tablet: INITIAL_TABLET,
  ready: {},
  top: PLACEHOLDER_TOP,
  newFloors: [],
});

let state: InteriorState = initial(HQ_SEED_DEFAULT);
const listeners = new Set<() => void>();

function commit(next: InteriorState) {
  const keys = Object.keys(next) as (keyof InteriorState)[];
  if (keys.every((k) => next[k] === state[k])) return;
  state = next;
  interiorSession.active = next.active;
  interiorSession.level = next.level;
  interiorSession.seed = next.seed;
  interiorSession.ride = next.ride !== null;
  interiorSession.dollhouse = next.dollhouse;
  if (next.ride === null) {
    interiorSession.door = 1;
    interiorSession.counter = next.level;
    interiorSession.ticks = 0;
    interiorSession.direction = 0;
  }
  listeners.forEach((l) => l());
}

export const interiorStore = {
  get: (): InteriorState => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** The player walked in: lobby, level 0. */
  enter() {
    commit({ ...state, active: true, level: 0, ride: null, dollhouse: false, tablet: INITIAL_TABLET, ready: {} });
  },
  /** The player walked out, or the interior failed. Any ride or Dollhouse in progress is dropped. */
  exit() {
    commit({ ...state, active: false, level: 0, ride: null, dollhouse: false, tablet: INITIAL_TABLET, ready: {} });
  },
  /** The runtime says whether the Dollhouse is active (world mode while inside). */
  setDollhouse(dollhouse: boolean) {
    commit({ ...state, dollhouse });
  },
  /** Swaps the mounted floor. The new floor is not ready until it says so. */
  setLevel(level: number) {
    commit({ ...state, level, ready: { ...state.ready, [level]: false } });
  },
  setSeed(seed: number) {
    commit({ ...state, seed: clampSeed(seed) });
  },
  /** Which camera settings the explore camera is blending toward. */
  setCameraTarget(target: CameraTarget) {
    interiorSession.cameraTarget = target;
  },
  /** A floor has mounted and loaded. */
  markReady(level: number) {
    if (state.ready[level]) return;
    commit({ ...state, ready: { ...state.ready, [level]: true } });
  },
  /** Feeds a tablet event (cabin zone, dismiss) to the tablet reducer. */
  tabletEvent(event: TabletEvent) {
    commit({ ...state, tablet: tabletReduce(state.tablet, event) });
  },
  /** The floors the tablet lists. Called by the desk store once it exists. */
  setFloors(top: number, newFloors: readonly number[]) {
    commit({ ...state, top, newFloors: [...newFloors] });
  },
  /**
   * Starts a ride to `to`. Refused (returns false) when not inside, while a ride runs, while the
   * Dollhouse is active, for the
   * current level, for a level outside 0 to 27, and for the Amenity floor when it is not listed
   * (setting off and the player is elsewhere). The path is fixed here from the tablet list at this
   * moment, so a setting that changes during the ride cannot change it.
   */
  startRide(to: number): boolean {
    const s = state;
    if (!s.active || s.ride !== null || s.dollhouse || !Number.isInteger(to) || to < 0 || to > CEO_LEVEL || to === s.level) return false;
    const setting = amenityStore.get();
    if (to === AMENITY_LEVEL && !amenityListed(setting, s.level)) return false;
    const path = ridePath(entryLevels(s.top, setting, s.level), s.level, to);
    interiorSession.counter = s.level;
    interiorSession.ticks = 0;
    interiorSession.direction = to > s.level ? 1 : -1;
    commit({ ...s, ride: { from: s.level, to, path }, tablet: tabletReduce(s.tablet, "rideStart") });
    return true;
  },
  /** The ride is over: the doors are open on the destination, its New badge is gone. */
  finishRide() {
    const s = state;
    if (s.ride === null) return;
    // Special floors never carry a badge, so there is nothing to clear for them.
    const newFloors = s.level >= 1 && s.level <= 25 ? s.newFloors.filter((l) => l !== s.level) : s.newFloors;
    commit({ ...s, ride: null, tablet: tabletReduce(s.tablet, "rideDone"), newFloors: newFloors.length === s.newFloors.length ? s.newFloors : newFloors });
  },
  /** For tests: back to the initial state. */
  reset() {
    commit(initial(HQ_SEED_DEFAULT));
  },
};

export const useInterior = () => useSyncExternalStore(interiorStore.subscribe, interiorStore.get);
