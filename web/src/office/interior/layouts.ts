// One entry point for "the layout of level L at seed S", with a small memo. Pure.
// Level 0 is the hand-authored lobby and levels 26 and 27 are the hand-authored special floors
// (the Amenity floor and the CEO office): all three ignore the seed. Levels 1 to 25 are
// shell-only for now: walls, Core and Lift_Lobby with no furniture and no desks; `layoutFloor`
// replaces this later and is never used for levels 26 and 27.

import { LIFT_LOBBY } from "./dimensions";
import { lobbyLayout } from "./lobby";
import { CELL_IDS, CELL_RECTS, clearHeight, coreBlockers } from "./shell";
import { CEO_LEVEL, isSpecialLevel } from "./specialFloors";
import { specialLayout, validateSpecialLayout } from "./specialLayout";
import type { FloorLayout } from "./types";

function shellOnlyLayout(level: number, seed: number): FloorLayout {
  return {
    level,
    seed,
    zones: CELL_IDS.map((cell) => ({ cell, type: "open" as const, rect: CELL_RECTS[cell] })),
    furniture: [],
    desks: [],
    walkable: { blockers: coreBlockers(clearHeight(level)), extensions: [] },
    liftLobby: { ...LIFT_LOBBY },
  };
}

/** Violations of a layout, as readable messages. Only the special floors have rules so far. */
export function validateLayout(layout: FloorLayout): string[] {
  return isSpecialLevel(layout.level) ? validateSpecialLayout(layout) : [];
}

/** Logs every violation of a layout with `console.error`. Returns the violations. */
export function reportLayoutViolations(layout: FloorLayout): string[] {
  const violations = validateLayout(layout);
  for (const v of violations) console.error(`[interior] invalid layout of level ${layout.level}: ${v}`);
  return violations;
}

const MEMO_LIMIT = 64;
const memo = new Map<string, FloorLayout>();
const specials = new Map<number, FloorLayout>();

/**
 * The layout of a level. Equal arguments give equal results; the memo is not observable. Throws
 * `RangeError` unless `level` is an integer in 0 to 27.
 */
export function layoutFor(level: number, seed: number): FloorLayout {
  if (!Number.isInteger(level) || level < 0 || level > CEO_LEVEL) {
    throw new RangeError(`layoutFor: level ${level} is not an integer in 0..${CEO_LEVEL}`);
  }
  if (isSpecialLevel(level)) {
    // Keyed by level alone and kept for the session: there are two, and they ignore the seed.
    let layout = specials.get(level);
    if (!layout) {
      layout = specialLayout(level);
      // Development only: a special layout is checked the first time it is built, which is when
      // its floor mounts.
      if (import.meta.env?.DEV) reportLayoutViolations(layout);
      specials.set(level, layout);
    }
    return layout;
  }
  const key = level === 0 ? "lobby" : `${seed}:${level}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const layout = level === 0 ? lobbyLayout() : shellOnlyLayout(level, seed);
  if (memo.size >= MEMO_LIMIT) memo.clear();
  memo.set(key, layout);
  return layout;
}
