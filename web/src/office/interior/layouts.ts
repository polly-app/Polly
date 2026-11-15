// One entry point for "the layout of level L at seed S", with a small memo. Pure.
// Level 0 is the hand-authored lobby (seed-independent). Levels 1 and up are shell-only for now:
// walls, Core and Lift_Lobby with no furniture and no desks; `layoutFloor` replaces this in task 15.

import { LIFT_LOBBY } from "./dimensions";
import { lobbyLayout } from "./lobby";
import { CELL_IDS, CELL_RECTS, clearHeight, coreBlockers } from "./shell";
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

const MEMO_LIMIT = 64;
const memo = new Map<string, FloorLayout>();

/** The layout of a level. Equal arguments give equal results; the memo is not observable. */
export function layoutFor(level: number, seed: number): FloorLayout {
  const key = level <= 0 ? "lobby" : `${seed}:${level}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const layout = level <= 0 ? lobbyLayout() : shellOnlyLayout(level, seed);
  if (memo.size >= MEMO_LIMIT) memo.clear();
  memo.set(key, layout);
  return layout;
}
