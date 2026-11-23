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
import { type Building, currentBuilding, floorList, hasLevel, HQ_BUILDING, isHq, setCurrentBuilding } from "./building";
import { HQ_SEED_DEFAULT } from "./dimensions";
import { ridePath } from "./ride";
import { clampSeed } from "./seed";
import { isOfficeLevel } from "./officeLevels";
import { AMENITY_LEVEL, levelRank } from "./specialFloors";
import { entryLevels } from "./tabletEntries";
import { INITIAL_TABLET, tabletReduce, type TabletEvent, type TabletState } from "./tabletState";

export type CameraTarget = "outdoor" | "interior" | "ride";

/** A ride in progress: where it started, where it ends, and the levels the counter shows. */
export type RideInfo = { from: number; to: number; path: number[] };

export type InteriorState = {
  active: boolean;
  /** 0 is the lobby; office floors are 1 and up without end, past the Amenity floor (26) and the CEO office (27). */
  level: number;
  seed: number;
  ride: RideInfo | null;
  /**
   * True while the Dollhouse is active (the world view inside the HQ). It mirrors a value that the
   * runtime derives from the mode store, so this file never has to import `explore/mode.ts`.
   */
  dollhouse: boolean;
  tablet: TabletState;
  /**
   * Levels whose mounted floor is Destination_Ready (mounted, compiled, textures uploaded,
   * colliders built). Cleared for a level when its floor unmounts (Floor_Cache eviction, a seed or
   * theme change). Kept on entering or leaving the building: the lobby stays mounted outdoors and
   * reports once, before the walk-in, so clearing it then would hold a ride back to it forever.
   */
  ready: Record<number, boolean>;
  /** The destination of the ride in progress, mounted (hidden) and warmed from the moment it starts. */
  pending: number | null;
  /** The office floors that exist (the tablet lists them), lowest first. */
  floors: readonly number[];
  /** Office floors that show a New badge. */
  newFloors: number[];
  /** The id of the building the interior is in (`currentBuilding()`): "hq" unless in a department's tower. */
  building: string;
};

/**
 * The floors the lift serves in the current building, highest first: the tablet's list in the HQ,
 * the floors of a department's tower that exist (its residents' and its teams'), with the
 * player's own floor.
 */
export function liftLevels(floors: readonly number[], amenitySetting: boolean, current: number): number[] {
  const b = currentBuilding();
  if (isHq(b)) return entryLevels(floors, amenitySetting, current);
  const levels = new Set(floorList(b));
  if (current > 0) levels.add(current);
  return [...[...levels].sort((x, y) => y - x), 0];
}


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
  /**
   * The ride camera's blend toward `RIDE_CAM` (0 interior settings, 1 the ride rig), from the ride
   * time (see `rideCameraWeight` in ride.ts). 0 outside rides. Written by InteriorRuntime.
   */
  rideBlend: 0,
};

const initial = (seed: number): InteriorState => ({
  active: false,
  level: 0,
  seed,
  ride: null,
  dollhouse: false,
  tablet: INITIAL_TABLET,
  ready: {},
  pending: null,
  floors: [1],
  newFloors: [],
  building: currentBuilding().id,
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
    interiorSession.rideBlend = 0;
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
    commit({ ...state, active: true, level: 0, ride: null, dollhouse: false, tablet: INITIAL_TABLET, pending: null });
  },
  /** The player walked out, or the interior failed. Any ride or Dollhouse in progress is dropped. */
  exit() {
    commit({ ...state, active: false, level: 0, ride: null, dollhouse: false, tablet: INITIAL_TABLET, pending: null });
  },
  /** The runtime says whether the Dollhouse is active (world mode while inside). */
  setDollhouse(dollhouse: boolean) {
    commit({ ...state, dollhouse });
  },
  /**
   * Shows another floor. A floor kept in the Floor_Cache (or warmed since the ride started) keeps
   * its readiness; one that is not mounted yet is not ready until it says so.
   */
  setLevel(level: number) {
    commit({ ...state, level, ready: state.ready[level] ? state.ready : { ...state.ready, [level]: false } });
  },
  setSeed(seed: number) {
    commit({ ...state, seed: clampSeed(seed) });
  },
  /** Which camera settings the explore camera is blending toward. */
  setCameraTarget(target: CameraTarget) {
    interiorSession.cameraTarget = target;
  },
  /** A floor is Destination_Ready (see destinationReady.ts), or its 5 s fallback has passed. */
  markReady(level: number) {
    if (state.ready[level]) return;
    commit({ ...state, ready: { ...state.ready, [level]: true } });
  },
  /** A floor has unmounted: it must report again before the doors open on it. */
  markUnready(level: number) {
    if (!state.ready[level]) return;
    commit({ ...state, ready: { ...state.ready, [level]: false } });
  },
  /** Feeds a tablet event (cabin zone, dismiss) to the tablet reducer. */
  tabletEvent(event: TabletEvent) {
    commit({ ...state, tablet: tabletReduce(state.tablet, event) });
  },
  /** The office floors the tablet lists, and which of them are new. Set by the desk store. */
  setFloors(floors: readonly number[], newFloors: readonly number[]) {
    const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((l, i) => l === b[i]);
    if (same(floors, state.floors) && same(newFloors, state.newFloors)) return;
    commit({ ...state, floors: [...floors], newFloors: [...newFloors] });
  },
  /**
   * Starts a ride to `to`. Refused (returns false) when not inside, while a ride runs, while the
   * Dollhouse is active, for the
   * current level, for a level the lift does not list (no such floor now), and for the Amenity floor when it is not listed
   * (setting off and the player is elsewhere). The path is fixed here from the tablet list at this
   * moment, so a setting that changes during the ride cannot change it.
   */
  startRide(to: number): boolean {
    const s = state;
    if (!s.active || s.ride !== null || s.dollhouse || !hasLevel(to) || to === s.level) return false;
    const setting = amenityStore.get();
    if (isHq() && to === AMENITY_LEVEL && !amenityListed(setting, s.level)) return false;
    // Only to a floor the lift lists: one that exists (floors have no top, but empty ones are not there).
    const listed = liftLevels(s.floors, setting, s.level);
    if (!listed.includes(to)) return false;
    const path = ridePath(listed, s.level, to, levelRank);
    interiorSession.counter = s.level;
    interiorSession.ticks = 0;
    interiorSession.direction = levelRank(to) > levelRank(s.level) ? 1 : -1;
    // The destination is mounted hidden and starts warming in this same call (Floor_Cache).
    commit({ ...s, ride: { from: s.level, to, path }, pending: to, tablet: tabletReduce(s.tablet, "rideStart") });
    return true;
  },
  /** The ride is over: the doors are open on the destination, its New badge is gone. */
  finishRide() {
    const s = state;
    if (s.ride === null) return;
    // Special floors never carry a badge, so there is nothing to clear for them.
    const newFloors = isHq() && isOfficeLevel(s.level) ? s.newFloors.filter((l) => l !== s.level) : s.newFloors;
    commit({ ...s, ride: null, pending: null, tablet: tabletReduce(s.tablet, "rideDone"), newFloors: newFloors.length === s.newFloors.length ? s.newFloors : newFloors });
  },
  /**
   * Mounts `level` hidden and warms it without a ride (the map's teleport), exactly as a ride's
   * destination is; null stops. The floor reports through `ready` as usual. Refused during a ride.
   */
  prepare(level: number | null) {
    if (state.ride !== null) return;
    commit({ ...state, pending: level });
  },
  /**
   * Puts the player on `level` without a ride (the map's teleport): inside, on that floor, nothing
   * pending. The caller places the player. Refused (false) during a ride and for a level that is not a floor.
   */
  arrive(level: number): boolean {
    const s = state;
    if (s.ride !== null || !hasLevel(level)) return false;
    const ready = s.ready[level] ? s.ready : { ...s.ready, [level]: false };
    commit({ ...s, active: true, level, dollhouse: false, tablet: INITIAL_TABLET, pending: null, ready });
    return true;
  },
  /**
   * Moves the interior into another building (the HQ, or a department's tower). Outdoors only:
   * whatever was mounted or ready belongs to the old building, so readiness, the pending floor and
   * any ride are cleared and the level goes back to the lobby. Refused (false) while inside.
   */
  setBuilding(b: Building): boolean {
    if (b === currentBuilding()) return true;
    if (state.active) return false;
    setCurrentBuilding(b);
    commit({ ...state, building: b.id, level: 0, ride: null, pending: null, ready: {}, dollhouse: false, tablet: INITIAL_TABLET });
    return true;
  },
  /** For tests: back to the initial state. */
  reset() {
    setCurrentBuilding(HQ_BUILDING);
    commit(initial(HQ_SEED_DEFAULT));
  },
};

export const useInterior = () => useSyncExternalStore(interiorStore.subscribe, interiorStore.get);
