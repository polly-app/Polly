// One entry point for "the layout of level L at seed S", with a small memo. Pure.
// Level 0 is the hand-authored lobby and levels 26 and 27 are the hand-authored special floors
// (the Amenity floor and the CEO office): all three ignore the seed. Levels 1 to 25 are the
// office floors, each `layoutFloor(seed + level, level)`, so one seed gives the whole building.

import { buildingKey, currentBuilding, isHq } from "./building";
import { deptLayout } from "./deptLayouts";
import { layoutFloor, validateOfficeLayout } from "./layout";
import { lobbyLayout } from "./lobby";
import { CEO_LEVEL, isSpecialLevel } from "./specialFloors";
import { specialLayout, validateSpecialLayout } from "./specialLayout";
import type { FloorLayout } from "./types";

/** Violations of a layout, as readable messages. The lobby is hand-checked by its tests. */
export function validateLayout(layout: FloorLayout): string[] {
  // A department tower's floors are checked by their own tests (deptLayouts.test.ts).
  if (!isHq()) return [];
  if (isSpecialLevel(layout.level)) return validateSpecialLayout(layout);
  return layout.level >= 1 ? validateOfficeLayout(layout) : [];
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
  const b = currentBuilding();
  if (!isHq(b)) {
    // A department's tower: its own compact floors, no seed.
    const key = `${buildingKey(b)}${level}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const layout = deptLayout(b, level);
    if (memo.size >= MEMO_LIMIT) memo.clear();
    memo.set(key, layout);
    return layout;
  }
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
  const key = buildingKey() + (level === 0 ? "lobby" : `${seed}:${level}`);
  const hit = memo.get(key);
  if (hit) return hit;
  const layout = level === 0 ? lobbyLayout() : layoutFloor(seed + level, level);
  if (memo.size >= MEMO_LIMIT) memo.clear();
  memo.set(key, layout);
  return layout;
}
