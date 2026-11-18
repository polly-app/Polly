// Where the table stands in the world, so the server can check that a person taking an end is
// standing at it, and the client can turn table-frame positions into world ones. Pure numbers: the
// web tests (office/games/__tests__/place.test.ts) check them against the HQ layout (`GAME_X` in
// interior/specialLayout.ts, the HQ lot in world/city.ts, `floorY` for level 26), so a layout
// change that moves the table fails a test instead of breaking the game silently.

import { facing, TABLE_HALF_L } from "./constants";

/** The building and floor the table is on (a presence `Space`). */
export const TABLE_SPACE = { k: "building", id: "hq", level: 26 } as const;

/** The HQ lot's centre and turn (world), the table's HQ-local centre, and the floor height. */
export const TABLE_PLACE = {
  lotX: 0,
  lotZ: 0,
  lotRy: 1.2207963267948967,
  hqX: 10.1,
  hqZ: 0,
  floorY: 116.96403310135565,
} as const;

/** Where a person stands to play an end: this far behind the end line. */
export const STAND_BEHIND = 0.75;

const c = Math.cos(TABLE_PLACE.lotRy);
const s = Math.sin(TABLE_PLACE.lotRy);

/** Table frame (x, y, z) to world (x, y, z). */
export function tableToWorld(x: number, y: number, z: number): [number, number, number] {
  const hx = x + TABLE_PLACE.hqX;
  const hz = z + TABLE_PLACE.hqZ;
  return [TABLE_PLACE.lotX + c * hx + s * hz, TABLE_PLACE.floorY + y, TABLE_PLACE.lotZ - s * hx + c * hz];
}

/** World (x, y, z) to the table frame. */
export function worldToTable(x: number, y: number, z: number): [number, number, number] {
  const dx = x - TABLE_PLACE.lotX;
  const dz = z - TABLE_PLACE.lotZ;
  return [c * dx - s * dz - TABLE_PLACE.hqX, y - TABLE_PLACE.floorY, s * dx + c * dz - TABLE_PLACE.hqZ];
}

/** A world yaw (forward is (sin yaw, cos yaw)) for a direction (dx, dz) in the table frame. */
export function tableYawToWorld(dx: number, dz: number): number {
  const wx = c * dx + s * dz;
  const wz = -s * dx + c * dz;
  return Math.atan2(wx, wz);
}

/** Where the player of `seat` stands (world), and the yaw that faces the table. */
export function standPoint(seat: 0 | 1): { x: number; y: number; z: number; yaw: number } {
  const f = facing(seat);
  const [x, y, z] = tableToWorld(-f * (TABLE_HALF_L + STAND_BEHIND), 0, 0);
  return { x, y, z, yaw: tableYawToWorld(f, 0) };
}
