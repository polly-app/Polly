// The fixed floor shell shared by the lobby and every office floor: the 8 zone cells around the
// Core, the Core's collision blocks, the cabin and the heights. Pure.

import { CABIN, CABIN_FRONT_Z, CELL_LINES, CORE, DOOR_HALF, FLOOR_H, LIFT_LOBBY, LOBBY_H } from "./dimensions";
import { HQ_GRID } from "../world/hqGrid";
import type { Blocker, CellId, Rect } from "./types";

export const CELL_IDS: readonly CellId[] = ["c00", "c10", "c20", "c01", "c21", "c02", "c12", "c22"];

/** Rectangle of a cell: columns run along +x, rows along +z. */
export function cellRect(id: CellId): Rect {
  const col = Number(id[1]);
  const row = Number(id[2]);
  return { x0: CELL_LINES[col], z0: CELL_LINES[row], x1: CELL_LINES[col + 1], z1: CELL_LINES[row + 1] };
}

export const CELL_RECTS: Record<CellId, Rect> = Object.fromEntries(CELL_IDS.map((id) => [id, cellRect(id)])) as Record<CellId, Rect>;

/** The cell containing (x, z), or null over the Core or outside the cell grid. */
export function cellAt(x: number, z: number): CellId | null {
  const index = (v: number) => (v < CELL_LINES[0] || v > CELL_LINES[3] ? -1 : v < CELL_LINES[1] ? 0 : v < CELL_LINES[2] ? 1 : 2);
  const col = index(x);
  const row = index(z);
  if (col < 0 || row < 0 || (col === 1 && row === 1)) return null;
  return `c${col}${row}` as CellId;
}

/** Clear height between a level's floor surface and its ceiling underside. */
export function clearHeight(level: number): number {
  return level <= 0 ? LOBBY_H - 0.02 : FLOOR_H - HQ_GRID.slab;
}

const block = (x0: number, z0: number, x1: number, z1: number, height: number): Blocker => ({
  rect: { x0, z0, x1, z1 },
  height,
  kind: "core",
});

/**
 * The Core as collision blocks: the solid mass around the lift alcove and the cabin. The alcove
 * (open toward +z) and the cabin (reached through the 1.8 m door) stay free.
 */
export function coreBlockers(height: number): Blocker[] {
  const { x0, z0, x1, z1 } = CORE;
  const a = LIFT_LOBBY.x0; // alcove edges, +-2.5
  const b = LIFT_LOBBY.x1;
  return [
    block(x0, z0, a, z1, height), // west of the alcove
    block(b, z0, x1, z1, height), // east of the alcove
    block(a, z0, b, CABIN.z0, height), // behind the cabin
    block(a, CABIN.z0, CABIN.x0, CABIN.z1, height), // cabin west wall
    block(CABIN.x1, CABIN.z0, b, CABIN.z1, height), // cabin east wall
    block(a, CABIN.z1, -DOOR_HALF, CABIN_FRONT_Z, height), // cabin front wall, west of the door
    block(DOOR_HALF, CABIN.z1, b, CABIN_FRONT_Z, height), // and east of it
  ];
}
