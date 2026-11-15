// Fixed numbers of the HQ interior, in HQ-local metres (see types.ts for the frame).
// Pure: no React, Three.js or DOM imports. Values come from the design's "Resolved values" and
// "Core, lift and entrance numbers" tables.

import { HQ_GRID, HQ_SEED } from "../world/hqGrid";
import { PLATES, rowStart } from "./specialFloors";
import type { Rect } from "./types";

const deg = (d: number) => (d * Math.PI) / 180;

// --- Shell -----------------------------------------------------------------------------------

/** The HQ's lowest tier is `chamfer(34, 34, 7)`: straight faces at +-17, diagonals at |x|+|z| = 27. */
export const GLASS_HALF = PLATES[0].half;
export const GLASS_DIAG = PLATES[0].diag;
/** The interior wall line sits this far inside the glass line. */
export const WALL_INSET = 0.1;
/** Distance kept between the body and any wall or furniture (the explore TOWER_MARGIN). */
export const BODY_MARGIN = 0.4;

/** Cell boundaries on both axes. Cell `c{col}{row}` spans CELL_LINES[col..col+1] by CELL_LINES[row..row+1]. */
export const CELL_LINES = [-16.9, -4.5, 4.5, 16.9] as const;

// --- Core, lift and entrance -----------------------------------------------------------------

export const CORE: Rect = { x0: -4.5, z0: -4.5, x1: 4.5, z1: 4.5 };
/** The alcove in front of the lift doors, open toward +z. */
export const LIFT_LOBBY: Rect = { x0: -2.5, z0: 1.7, x1: 2.5, z1: 4.5 };
/** The cabin interior, 3.0 x 3.0 m. */
export const CABIN: Rect = { x0: -1.5, z0: -1.5, x1: 1.5, z1: 1.5 };
/** Z of the cabin's front wall (its outer face) and the half width of the door opening. */
export const CABIN_FRONT_Z = 1.7;
export const DOOR_HALF = 0.9;
export const LIFT_CABIN_ZONE: Rect = { x0: -1, z0: -1, x1: 1, z1: 1 };
/** Where the player stands during a ride, facing +z. */
export const RIDE_STAND: readonly [number, number] = [0, 0.5];

/** The front entrance: a doorway through the porch front and the facade. */
export const ENTRANCE = {
  /** Clear width is 2 * halfWidth = 4.0 m. */
  halfWidth: 2.0,
  height: 3.4,
  /** The glass porch between the facade line and its front opening. */
  porchHalf: 3.2,
  facadeZ: 17,
  porchFrontZ: 19.3,
  /** The plane whose crossing toggles Interior_Active. */
  thresholdZ: 19.0,
} as const;
export const ENTRANCE_THRESHOLD_Z = ENTRANCE.thresholdZ;

/** Walkable strip outside the octagon: from inside the lobby to just past the porch front. */
export const ENTRANCE_CORRIDOR: Rect = { x0: -2.4, z0: 16.0, x1: 2.4, z1: 20.3 };

// --- Heights ---------------------------------------------------------------------------------

/** Floor-to-floor height of the office floors, on the facade grid. */
export const FLOOR_H = HQ_GRID.floorH;
/** Height of the double-height lobby. Office level 1 starts here. */
export const LOBBY_H = HQ_GRID.lobbyH;
export const MAX_LEVEL = 25;

/**
 * Floor surface height of a level. The lobby skin sits 0.02 m over the forecourt paving. Levels
 * 1 to 27 sit on their facade row (`rowStart`), so the Amenity floor (26) and the CEO office (27)
 * land in their own tiers.
 */
export function floorY(level: number, baseY: number): number {
  if (level <= 0) return baseY + 0.02;
  return baseY + rowStart(level) + HQ_GRID.slab;
}

/** Underside of the ceiling of a level: the top of its row, where the next spandrel band starts. */
export function ceilingY(level: number, baseY: number): number {
  if (level <= 0) return baseY + LOBBY_H;
  return baseY + rowStart(level) + FLOOR_H;
}

/** Clear height between a level's floor surface and its ceiling underside. */
export function clearHeight(level: number): number {
  return ceilingY(level, 0) - floorY(level, 0);
}

// --- Camera ----------------------------------------------------------------------------------

/** Follow-camera distance and pitch indoors (outdoors: 4.4 m and 11 degrees). */
export const INTERIOR_CAM = { dist: 3.0, pitch: deg(22) } as const;
/** Inside the lift cabin during a ride. */
export const RIDE_CAM = { dist: 1.9, pitch: deg(14) } as const;
/** Seconds to blend between the outdoor and interior camera settings. */
export const CAMERA_BLEND_TIME = 0.6;

// --- Misc ------------------------------------------------------------------------------------

export const HQ_SEED_DEFAULT = 1000;
export { HQ_SEED };
/** Detail cull radius from the player while inside, in metres. */
export const DETAIL_CULL_DISTANCE = 110;
/** The cull is recomputed once the player has moved this far since the last pass. */
export const DETAIL_CULL_STEP = 5;
