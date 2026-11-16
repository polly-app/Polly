// The fixed floor shell shared by the lobby and every office floor: the 9 zone cells (the Core
// and the lift lobby in the back cell `c10`), the Core's collision blocks and the heights. Pure.

import { CELL_LINES, clearHeight as levelClearHeight } from "./dimensions";
import type { LiftFrame } from "./liftFrame";
import { wallLineCorners } from "./panelPosts";
import type { Plate } from "./specialFloors";
import type { Blocker, GridCellId, Rect } from "./types";

export const CELL_IDS: readonly GridCellId[] = ["c00", "c10", "c20", "c01", "c11", "c21", "c02", "c12", "c22"];

/** Rectangle of a cell: columns run along +x, rows along +z. */
export function cellRect(id: GridCellId): Rect {
  const col = Number(id[1]);
  const row = Number(id[2]);
  return { x0: CELL_LINES[col], z0: CELL_LINES[row], x1: CELL_LINES[col + 1], z1: CELL_LINES[row + 1] };
}

export const CELL_RECTS: Record<GridCellId, Rect> = Object.fromEntries(CELL_IDS.map((id) => [id, cellRect(id)])) as Record<GridCellId, Rect>;

/** The cell containing (x, z), or null outside the cell grid. */
export function cellAt(x: number, z: number): GridCellId | null {
  const index = (v: number) => (v < CELL_LINES[0] || v > CELL_LINES[3] ? -1 : v < CELL_LINES[1] ? 0 : v < CELL_LINES[2] ? 1 : 2);
  const col = index(x);
  const row = index(z);
  if (col < 0 || row < 0) return null;
  return `c${col}${row}` as GridCellId;
}

/** Clear height between a level's floor surface and its ceiling underside. */
export const clearHeight = levelClearHeight;

/**
 * The Core's front cladding (shellFinish.ts): a dark felt backing `backing` thick, the oak slats
 * on it standing `depth` proud of the Core's front face in all. Anything hung on the flanks hangs
 * on the slats' faces.
 */
export const CORE_CLADDING = { backing: 0.012, depth: 0.05 } as const;

const block = (x0: number, z0: number, x1: number, z1: number, height: number): Blocker => ({
  rect: { x0, z0, x1, z1 },
  height,
  kind: "core",
});

/**
 * The Core as collision blocks: the solid mass around the door recess and the cabin. The recess
 * (open toward +z) and the cabin (reached through the 1.8 m door) stay free.
 */
export function coreBlockers(frame: LiftFrame, height: number): Blocker[] {
  const { core, cabin, recess, cabinFrontZ, doorHalf } = frame;
  const a = recess.x0; // recess edges, +-2.5
  const b = recess.x1;
  return [
    block(core.x0, core.z0, a, core.z1, height), // west of the recess
    block(b, core.z0, core.x1, core.z1, height), // east of the recess
    block(a, core.z0, b, cabin.z0, height), // behind the cabin (the shaft wall on the facade)
    block(a, cabin.z0, cabin.x0, cabin.z1, height), // cabin west wall
    block(cabin.x1, cabin.z0, b, cabin.z1, height), // cabin east wall
    block(a, cabin.z1, -doorHalf, cabinFrontZ, height), // cabin front wall, west of the door
    block(doorHalf, cabin.z1, b, cabinFrontZ, height), // and east of it
  ];
}

/** Corner columns: square, 0.5 m, on the bisector of each corner of the wall line. */
export const COLUMN = { size: 0.5 } as const;

/**
 * Where the corner columns stand: one per corner of the wall line, its centre on the corner's
 * bisector so that one corner of the square points into the glass corner. `yaw` turns the square.
 */
export function columnCentres(plate: Plate): { x: number; z: number; yaw: number }[] {
  return wallLineCorners(plate).map(([x, z]) => {
    const l = Math.hypot(x, z);
    const ux = -x / l;
    const uz = -z / l;
    const c = COLUMN.size / Math.SQRT2;
    return { x: x + ux * c, z: z + uz * c, yaw: Math.atan2(ux, uz) + Math.PI / 4 };
  });
}

/** The corner columns as wall blockers up to the ceiling, turned with the columns. */
export function columnBlockers(plate: Plate, height: number): Blocker[] {
  const h = COLUMN.size / 2;
  return columnCentres(plate).map(({ x, z, yaw }) => ({ rect: { x0: x - h, z0: z - h, x1: x + h, z1: z + h }, height, kind: "wall", angle: yaw }));
}
