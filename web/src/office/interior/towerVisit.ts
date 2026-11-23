// Putting the player into a department's tower, or taking them out, behind a fade. Players walk in
// and out through the doorway (InteriorRuntime, as at the HQ); this is for the rest: the benchmark
// going straight in, a department moving out while the player is inside, a teleport, the
// interior's error boundary. Going in: the screen fades, the interior moves into the tower
// (`interiorStore.setBuilding`, which unmounts the HQ's lobby and mounts the tower's, hidden), the
// tower's lobby warms up exactly as the HQ's does outdoors (programs compiled, textures uploaded,
// colliders ready), and only then is the player put inside its front doors and the screen cleared.
// Leaving is the same the other way: the HQ becomes the building again (its lobby mounts and warms
// behind the fade), and the player stands on the tower's doorstep. One interior is live at a time.
//
// Whatever the mount and the warm-up cost happens behind the fade. The fade itself is DOM
// (`TowerFade`), driven by `towerVisit.get().dark`.

import { useSyncExternalStore } from "react";
import { playerControl } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { lotPoint } from "../world/city";
import { type Building, currentBuilding, HQ_BUILDING, isHq } from "./building";
import { lobbyDoor } from "./deptLayouts";
import { interiorSession, interiorStore } from "./interiorStore";

/** Seconds the screen takes to fade out or in (matches `.dpt-fade` in departments.css). */
export const FADE_S = 0.28;
/** The longest wait for the new lobby to warm up; floors report ready within 5 s at worst. */
const READY_TIMEOUT_MS = 6000;
/** How far in front of the tower's facade the player stands on leaving. */
const DOORSTEP = 3.2;

type State = { dark: boolean; busy: boolean };
let state: State = { dark: false, busy: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const frames = (n: number) =>
  new Promise<void>((resolve) => {
    const step = (k: number) => (k <= 0 ? resolve() : requestAnimationFrame(() => step(k - 1)));
    step(n);
  });

/** Resolves once `ok()` holds (checked on store changes and every 100 ms), or after `ms`. */
function until(ok: () => boolean, ms: number): Promise<boolean> {
  if (ok()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (v: boolean) => {
      off();
      clearInterval(poll);
      clearTimeout(timer);
      resolve(v);
    };
    const check = () => ok() && done(true);
    const off = interiorStore.subscribe(check);
    const poll = setInterval(check, 100);
    const timer = setTimeout(() => done(ok()), ms);
  });
}

async function fade(dark: boolean) {
  set({ dark });
  await sleep(FADE_S * 1000 + 20);
}

const lobbyReady = () => interiorStore.get().ready[0] === true;

/** Where the player stands outside a tower's front doors, facing away from them. */
export function doorstep(b: Building): { x: number; z: number; yaw: number } {
  const [x, z] = lotPoint(b.lot, 0, b.lot.d / 2 + DOORSTEP);
  return { x, z, yaw: b.lot.ry };
}

export const towerVisit = {
  get: (): State => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },

  /**
   * Takes the player into `b` (a department's tower), standing inside its front doors facing the
   * lift. Refused (false) indoors, in the world view, or while another visit is under way.
   */
  async enter(b: Building): Promise<boolean> {
    if (state.busy || interiorSession.active || isHq(b) || modeStore.get() !== "explore" || modeStore.flying()) return false;
    set({ busy: true });
    const wasLocked = playerControl.locked;
    playerControl.locked = true;
    try {
      await fade(true);
      if (!interiorStore.setBuilding(b)) return false;
      await until(lobbyReady, READY_TIMEOUT_MS);
      const door = lobbyDoor(b);
      const [x, z] = lotPoint(b.lot, door.arrive.x, door.arrive.z);
      interiorStore.enter();
      playerControl.place = { x, z, yaw: b.lot.ry + door.arrive.yaw };
      await frames(2);
      return true;
    } finally {
      playerControl.locked = wasLocked;
      await fade(false);
      set({ busy: false });
    }
  },

  /**
   * Takes the player straight to `level` of `b` (a department's tower), behind the fade: the
   * tower's lobby and then that floor are mounted and warmed, and the player is put at `spot()`
   * (tower-local metres and yaw, read once the tower is the building, so its layouts can be
   * used). The map's teleport to an agent who sits in a studio. Refused (false) indoors, in the
   * world view, or while another visit is under way; false too when the floor never got ready.
   */
  async enterAt(b: Building, level: number, spot: () => { x: number; z: number; yaw: number; cam?: number } | null): Promise<boolean> {
    if (state.busy || interiorSession.active || isHq(b) || modeStore.get() !== "explore" || modeStore.flying()) return false;
    set({ busy: true });
    const wasLocked = playerControl.locked;
    playerControl.locked = true;
    try {
      await fade(true);
      if (!interiorStore.setBuilding(b)) return false;
      await until(lobbyReady, READY_TIMEOUT_MS);
      interiorStore.prepare(level);
      const ready = await until(() => interiorStore.get().ready[level] === true, READY_TIMEOUT_MS);
      const at = ready ? spot() : null;
      if (!at || !interiorStore.arrive(level)) {
        // The floor did not come: in at the front doors instead, as a walk-in would.
        interiorStore.prepare(null);
        const door = lobbyDoor(b);
        const [x, z] = lotPoint(b.lot, door.arrive.x, door.arrive.z);
        interiorStore.enter();
        playerControl.place = { x, z, yaw: b.lot.ry + door.arrive.yaw };
        await frames(2);
        return false;
      }
      const [x, z] = lotPoint(b.lot, at.x, at.z);
      playerControl.place = { x, z, yaw: b.lot.ry + at.yaw, ...(at.cam === undefined ? {} : { cam: b.lot.ry + at.cam }) };
      await frames(2);
      return true;
    } finally {
      playerControl.locked = wasLocked;
      await fade(false);
      set({ busy: false });
    }
  },

  /** Takes the player out of the department's tower onto its doorstep. False when not in one. */
  async leave(): Promise<boolean> {
    const b = currentBuilding();
    if (state.busy || isHq(b) || interiorSession.ride) return false;
    set({ busy: true });
    const wasLocked = playerControl.locked;
    playerControl.locked = true;
    try {
      await fade(true);
      towerVisit.leaveNow();
      await until(lobbyReady, READY_TIMEOUT_MS);
      await frames(2);
      return true;
    } finally {
      playerControl.locked = wasLocked;
      await fade(false);
      set({ busy: false });
    }
  },

  /**
   * The HQ as the building again at once; a player inside the tower goes onto its doorstep (the
   * map's teleport, which has its own effect, and the interior's error boundary). No-op in the HQ.
   */
  leaveNow(): void {
    const b = currentBuilding();
    if (isHq(b)) return;
    const inside = interiorSession.active;
    interiorStore.exit();
    interiorStore.setBuilding(HQ_BUILDING);
    if (inside) playerControl.place = doorstep(b);
  },
};

export const useTowerVisit = (): State => useSyncExternalStore(towerVisit.subscribe, towerVisit.get);

// Dev only: lets the console walk into a tower (like `__map`, `__explore`).
if (import.meta.env.DEV && typeof window !== "undefined")
  (window as unknown as { __towers?: unknown }).__towers = { towerVisit, interiorStore, playerControl, currentBuilding, doorstep };
