// Which agent sits at which desk, and which office floors exist. Pure: no React, Three.js or DOM.
//
// Only levels 1 to 25 have desks. The Amenity floor (26) and the CEO office (27) take no desk, no
// New badge and no pin: `pinLevelFor` maps every other level to 0, and `activeFloors` and
// `topFloor` never go above `MAX_LEVEL`.
//
// This is the placement part of the desk store. The storage part (`deskState` parsing and the
// store that re-runs `assignDesks`) is not built yet, so the app does not assign desks.

import { MAX_LEVEL } from "./dimensions";
import type { AgentSpec } from "./roster";
import type { DeskId, FloorLayout } from "./types";

export type DeskState = {
  /** Agent id to desk. */
  assignment: Record<string, DeskId>;
  /** Levels that show a New badge. */
  newFloors: number[];
};

export const EMPTY_DESK_STATE: DeskState = { assignment: {}, newFloors: [] };

/** Work floors that always exist, empty or not: floors 1 and 2. More open as they fill. */
export const MIN_FLOORS = 2;

const isOfficeLevel = (level: number): boolean => Number.isInteger(level) && level >= 1 && level <= MAX_LEVEL;

/** The level that keeps a floor alive for the player standing on it: 1 to 25, else 0 (no pin). */
export const pinLevelFor = (level: number): number => (isOfficeLevel(level) ? level : 0);

/** The level a Desk_Id such as "L3-D07" names, or null. */
export function deskLevel(id: string): number | null {
  const m = /^L(\d+)-D\d{2,}$/.exec(id);
  if (!m) return null;
  const level = Number(m[1]);
  return isOfficeLevel(level) ? level : null;
}

/** The highest level with an assigned desk, or 1 when there is none. */
export function topFloor(assignment: Readonly<Record<string, string>>): number {
  let top = 1;
  for (const id of Object.values(assignment)) top = Math.max(top, deskLevel(id) ?? 1);
  return top;
}

/** The floors that exist: `1 .. max(top, pin, MIN_FLOORS)`. */
export function activeFloors(state: DeskState, pinLevel: number): number[] {
  const highest = Math.max(topFloor(state.assignment), pinLevelFor(pinLevel), MIN_FLOORS);
  return Array.from({ length: highest }, (_, i) => i + 1);
}

/** The desk state after the player arrives on `level`: its New badge is gone. Other levels stay. */
export const clearBadge = (state: DeskState, level: number): DeskState =>
  state.newFloors.includes(level) ? { ...state, newFloors: state.newFloors.filter((l) => l !== level) } : state;

/**
 * Keeps the desks that are still valid, gives every other agent a desk in roster order, and
 * prunes the badges of floors that no longer exist.
 *
 * Placement of an unassigned agent: (a) on the lowest active floor that has a desk pod already
 * holding an agent of the same department, the free desk with the lowest ordinal in that pod;
 * (b) else the free desk with the lowest ordinal on the lowest active floor that has one;
 * (c) else the first desk of floor `top + 1` (marked new), when that is within `MAX_LEVEL`.
 * Floors 1 to `MIN_FLOORS` always count as active, so the first new floor is the third.
 *
 * `teamSeats` (agent id to desk) seats the agents of teams exactly where their team sits. The
 * levels of those desks belong to the teams: nobody else keeps or gets a desk there.
 */
export function assignDesks(
  prev: DeskState,
  roster: readonly AgentSpec[],
  layoutOf: (level: number) => FloorLayout,
  pinLevel: number,
  teamSeats: Readonly<Record<string, DeskId>> = {},
): DeskState {
  const pin = pinLevelFor(pinLevel);
  const assignment: Record<string, DeskId> = {};
  const taken = new Set<DeskId>();
  const reserved = new Set<number>();
  for (const id of Object.values(teamSeats)) {
    const level = deskLevel(id);
    if (level !== null) reserved.add(level);
  }

  // 0. Team agents sit at their team's desks.
  for (const agent of roster) {
    const id = teamSeats[agent.id];
    const level = id === undefined ? null : deskLevel(id);
    if (id === undefined || level === null || taken.has(id)) continue;
    if (!layoutOf(level).desks.some((d) => d.id === id)) continue;
    assignment[agent.id] = id;
    taken.add(id);
  }

  // 1. Normalise: only desks that exist, one agent per desk (the earlier in roster order wins).
  //    An agent's own desk (its backend record names one) comes before any earlier assignment.
  //    Neither may land on a floor that belongs to a team.
  const usable = (id: DeskId | undefined): id is DeskId => {
    const level = id === undefined ? null : deskLevel(id);
    return (
      id !== undefined && level !== null && !taken.has(id) && !reserved.has(level) &&
      layoutOf(level).desks.some((d) => d.id === id)
    );
  };
  for (const agent of roster) {
    if (assignment[agent.id] !== undefined || !usable(agent.desk)) continue;
    assignment[agent.id] = agent.desk;
    taken.add(agent.desk);
  }
  for (const agent of roster) {
    if (assignment[agent.id] !== undefined) continue;
    const id = prev.assignment[agent.id];
    if (!usable(id)) continue;
    assignment[agent.id] = id;
    taken.add(id);
  }
  const newFloors = new Set(prev.newFloors.filter(isOfficeLevel));
  const departmentOf = new Map(roster.map((a) => [a.id, a.department]));

  // 2. Place the others.
  for (const agent of roster) {
    if (assignment[agent.id] !== undefined) continue;
    const top = Math.max(topFloor(assignment), pin, MIN_FLOORS);
    let chosen: DeskId | null = null;

    // (a) a pod that already holds the same department
    for (let level = 1; level <= top && chosen === null; level++) {
      if (reserved.has(level)) continue;
      const desks = layoutOf(level).desks;
      const podHasDepartment = (cell: string) =>
        desks.some((d) => d.cell === cell && Object.entries(assignment).some(([who, id]) => id === d.id && departmentOf.get(who) === agent.department));
      const free = desks.filter((d) => !taken.has(d.id) && podHasDepartment(d.cell));
      if (free.length > 0) chosen = free.reduce((a, b) => (b.ordinal < a.ordinal ? b : a)).id;
    }
    // (b) the lowest free desk
    for (let level = 1; level <= top && chosen === null; level++) {
      if (reserved.has(level)) continue;
      const free = layoutOf(level).desks.filter((d) => !taken.has(d.id));
      if (free.length > 0) chosen = free.reduce((a, b) => (b.ordinal < a.ordinal ? b : a)).id;
    }
    // (c) a new floor
    let fresh = top + 1;
    while (reserved.has(fresh)) fresh += 1;
    if (chosen === null && fresh <= MAX_LEVEL) {
      const desks = layoutOf(fresh).desks;
      if (desks.length > 0) {
        chosen = desks.reduce((a, b) => (b.ordinal < a.ordinal ? b : a)).id;
        newFloors.add(fresh);
      }
    }
    if (chosen !== null) {
      assignment[agent.id] = chosen;
      taken.add(chosen);
    }
  }

  // 3. Prune the badges of floors that are gone.
  const highest = Math.max(topFloor(assignment), pin, MIN_FLOORS);
  return { assignment, newFloors: [...newFloors].filter((l) => l <= highest).sort((a, b) => a - b) };
}
