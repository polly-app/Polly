// The HQ approach: as the camera comes near the HQ from outside, the lobby (kept mounted, hidden
// and warmed outdoors) is shown and the ground-floor glass turns see-through, so the lobby is in
// view, lit and furnished, before anyone walks in. Walking in then builds, compiles and first-draws
// nothing: all of that happened out on the plaza, a few objects per frame.
//
// The order matters both ways. Coming near: the lobby is revealed first (a few materials per
// frame, see reveal.ts), and the glass opens once the whole lobby is drawn. Going away: the glass
// closes first (back to the painted rooms of the curtain-wall shader), and the lobby is hidden once
// it is shut, so the tower is never seen hollow.
//
// A department's tower works the same way while it is the current building (InteriorRuntime moves
// the interior into the walk-in tower the camera comes near): its front window opens instead.
//
// `approachStore` is for React (Interior.tsx mounts the lobby visible while it is true);
// `lobbyGlass` is the uniform the HQ's glass reads, `towerLobbyGlass` a tower's. All are driven by
// InteriorRuntime.

import { useSyncExternalStore } from "react";
import type { Lot } from "../world/city";
import { type Building, HQ_BUILDING, isHq } from "./building";

export const APPROACH = {
  /**
   * Camera distance from the middle of the lobby (HQ-local, 3.5 m up) under which the lobby shows,
   * in metres: about 27 m in front of the doors for the explore camera. The lobby costs about 90
   * draw calls while it shows, so it only shows near the HQ.
   */
  show: 50,
  /** And over which it hides again (hysteresis, so standing at the edge does not flicker). */
  hide: 58,
  /** Seconds the glass takes to open or close. */
  fade: 0.6,
  /** Height of the point the distance is measured to, above the HQ base. */
  centreY: 3.5,
  /**
   * Metres by which another building's lobby must be nearer than the current one's before the
   * interior moves there, so a camera halfway between two lobbies does not swap back and forth.
   */
  handover: 6,
} as const;

/** The camera's distance to the middle of `b`'s lobby (its axis, `APPROACH.centreY` up). */
export function lobbyDistance(b: Building, x: number, y: number, z: number): number {
  const lot = b.lot;
  return Math.hypot(x - lot.x, y - lot.baseY - APPROACH.centreY, z - lot.z);
}

/**
 * The building whose lobby should be loaded outdoors: the nearest walk-in tower the camera is
 * within `APPROACH.show` of, else the HQ (whose lobby is kept warm for its own walk-in).
 */
export function outdoorBuilding(towers: readonly Building[], x: number, y: number, z: number): Building {
  let best: Building = HQ_BUILDING;
  let bestD = Math.min(APPROACH.show, lobbyDistance(HQ_BUILDING, x, y, z));
  for (const b of towers) {
    const d = lobbyDistance(b, x, y, z);
    if (d < bestD) {
      best = b;
      bestD = d;
    }
  }
  return best;
}

/**
 * Whether the interior should leave `current` for another building's lobby: the one
 * `outdoorBuilding` picks is nearer the camera than `current`'s by more than `APPROACH.handover`.
 * Without this the current lobby holds on until the camera is `APPROACH.hide` from it, so standing
 * at the HQ's doors can keep the interior in a tower 57 m away and the HQ's doorway goes unwatched.
 */
export function handsOver(current: Building, towers: readonly Building[], x: number, y: number, z: number): boolean {
  const next = outdoorBuilding(towers, x, y, z);
  return next !== current && lobbyDistance(next, x, y, z) + APPROACH.handover < lobbyDistance(current, x, y, z);
}

/** Whether the camera is near: `was` the previous answer, `dist` the camera's distance to the lobby. */
export function nearLobby(was: boolean, dist: number): boolean {
  return was ? dist <= APPROACH.hide : dist < APPROACH.show;
}

/** One step of the glass openness toward `target` (0 or 1), `dt` seconds. */
export function stepOpen(open: number, target: number, dt: number): number {
  const k = dt / APPROACH.fade;
  return target > open ? Math.min(target, open + k) : Math.max(target, open - k);
}

export type ApproachPhase = { near: boolean; revealed: boolean; open: number };

/**
 * What the glass and the lobby should do this frame. `near` from `nearLobby`; `shown` whether the
 * store currently mounts the lobby visible; `revealed` whether its staggered reveal has finished.
 * Returns the new openness and whether the lobby should be visible (`show`).
 *
 *  - near: show the lobby; open the glass once the lobby is fully revealed.
 *  - not near: close the glass; hide the lobby once the glass is shut.
 */
export function approachStep(near: boolean, shown: boolean, revealed: boolean, open: number, dt: number): { show: boolean; open: number } {
  if (near) return { show: true, open: stepOpen(open, shown && revealed ? 1 : 0, dt) };
  const next = stepOpen(open, 0, dt);
  return { show: next > 0 ? shown : false, open: next };
}

let near = false;
const listeners = new Set<() => void>();

/** Whether the lobby is shown from outside. Set by InteriorRuntime. */
export const approachStore = {
  get: () => near,
  set(next: boolean) {
    if (next === near) return;
    near = next;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const useApproach = () => useSyncExternalStore(approachStore.subscribe, approachStore.get);

/**
 * What the per-frame code shares: whether the lobby's reveal has finished (set by the lobby floor),
 * and the HQ lobby glass openness, 0 the painted rooms to 1 see-through (read by the glass shader).
 */
export const lobbyReveal = { done: false };
export const lobbyGlass = { value: 0 };

const towerGlasses = new Map<Lot, { value: number }>();

/** The openness uniform a tower's front glass reads (one per tower, made on first ask). */
export function towerLobbyGlass(lot: Lot): { value: number } {
  let g = towerGlasses.get(lot);
  if (!g) towerGlasses.set(lot, (g = { value: 0 }));
  return g;
}

/** The glass that opens on to the lobby of `b`. */
export const lobbyGlassOf = (b: Building): { value: number } => (isHq(b) ? lobbyGlass : towerLobbyGlass(b.lot));

/** Every lobby glass there is (the HQ's first). */
export const allLobbyGlasses = (): { value: number }[] => [lobbyGlass, ...towerGlasses.values()];
