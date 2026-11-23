// Who sits where, kept across launches. The desk state (agent id to Desk_Id, and the floors that
// still show a New badge) is re-derived with `assignDesks` whenever the roster, the layout seed
// or the player's floor changes, and saved to localStorage. The floor list it implies (how many
// office floors exist, which are new) is pushed into the interior store for the tablet and the
// lift.
//
// A floor exists while someone sits on it (or the player stands on it); floor 1 always does. When
// the last desk is taken, the next agent opens the lowest free level, with a New badge until the
// player first rides there; when a floor empties it is gone again. There is no top floor.

import { useSyncExternalStore } from "react";
import { activeFloors, assignDesks, clearBadge as clearBadgeOf, type DeskState, EMPTY_DESK_STATE, pinLevelFor } from "./assignment";
import { HQ_BUILDING_ID, inHq, isHq, setFloorList } from "./building";
import { isOfficeLevel } from "./officeLevels";
import { interiorStore } from "./interiorStore";
import { layoutFor } from "./layouts";
import { rosterStore } from "./roster";
import { browserStorage, type KeyValueStorage } from "./themeStore";
import type { DeskId } from "./types";

export const DESK_KEY = "polly.interior.desks.v1";

const DESK_ID = /^L(\d+)-D\d{2,}$/;

/** Any stored value to a valid desk state. Never throws; anything unusable is dropped. */
export function parseDeskState(raw: unknown): DeskState {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return EMPTY_DESK_STATE;
    }
  }
  if (!value || typeof value !== "object") return EMPTY_DESK_STATE;
  const v = value as { assignment?: unknown; newFloors?: unknown };
  const assignment: Record<string, DeskId> = {};
  if (v.assignment && typeof v.assignment === "object" && !Array.isArray(v.assignment)) {
    for (const [agent, desk] of Object.entries(v.assignment as Record<string, unknown>)) {
      if (typeof desk === "string" && DESK_ID.test(desk)) assignment[agent] = desk as DeskId;
    }
  }
  const newFloors = Array.isArray(v.newFloors)
    ? [...new Set(v.newFloors.filter((l): l is number => typeof l === "number" && isOfficeLevel(l)))].sort((a, b) => a - b)
    : [];
  return { assignment, newFloors };
}

export const serializeDeskState = (s: DeskState): string => JSON.stringify({ assignment: s.assignment, newFloors: s.newFloors });

const sameState = (a: DeskState, b: DeskState) => serializeDeskState(a) === serializeDeskState(b);

export function createDeskStore(storage: KeyValueStorage | null = browserStorage()) {
  let state: DeskState = (() => {
    try {
      return parseDeskState(storage?.getItem(DESK_KEY) ?? null);
    } catch {
      return EMPTY_DESK_STATE;
    }
  })();
  const listeners = new Set<() => void>();
  /** Where the agents of teams sit (office/teams/floorSync.ts sets it). */
  let teamSeats: Readonly<Record<string, DeskId>> = {};

  const publish = () => {
    const s = interiorStore.get();
    const floors = activeFloors(state, s.active && isHq() ? s.level : 0);
    setFloorList(HQ_BUILDING_ID, floors);
    interiorStore.setFloors(floors, state.newFloors);
  };

  const commit = (next: DeskState) => {
    if (sameState(next, state)) {
      publish();
      return;
    }
    state = next;
    try {
      storage?.setItem(DESK_KEY, serializeDeskState(next));
    } catch {
      // Not persisted; the in-memory state still applies.
    }
    publish();
    listeners.forEach((l) => l());
  };

  /** Re-runs the assignment against the current roster, seed and the player's floor. */
  const refresh = () => {
    const s = interiorStore.get();
    // Desks are the HQ's, wherever the player is: in a department's tower nothing is pinned.
    const pin = s.active && isHq() ? pinLevelFor(s.level) : 0;
    commit(assignDesks(state, rosterStore.get(), (level) => inHq(() => layoutFor(level, s.seed)), pin, teamSeats));
  };

  return {
    get: (): DeskState => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    refresh,
    /** Seats the agents of teams (agent id to desk) and keeps everyone else off their floors. */
    setTeamSeats(seats: Readonly<Record<string, DeskId>>) {
      teamSeats = seats;
      refresh();
    },
    /** The player arrived on `level`: its New badge goes. */
    clearBadge(level: number) {
      commit(clearBadgeOf(state, level));
    },
    /**
     * Follows the roster and the interior (seed, floor) until the returned function is called.
     * Runs one assignment at once.
     */
    connect(): () => void {
      let last = { seed: interiorStore.get().seed, level: interiorStore.get().level, active: interiorStore.get().active };
      const offRoster = rosterStore.subscribe(refresh);
      const offInterior = interiorStore.subscribe(() => {
        const s = interiorStore.get();
        if (s.seed === last.seed && s.level === last.level && s.active === last.active) return;
        last = { seed: s.seed, level: s.level, active: s.active };
        refresh();
      });
      refresh();
      return () => {
        offRoster();
        offInterior();
      };
    },
  };
}

export const deskStore = createDeskStore();

export const useDeskState = (): DeskState => useSyncExternalStore(deskStore.subscribe, deskStore.get);

/** The level of an agent's desk, or null when the agent has none. */
export function agentLevel(state: DeskState, agentId: string): number | null {
  const id = state.assignment[agentId];
  const m = id ? DESK_ID.exec(id) : null;
  return m ? Number(m[1]) : null;
}
