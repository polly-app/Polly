// Sizes of the furniture kit and how a placement is built from them. Pure.
//
// Two rectangles per placement: the nominal `footprint` from FURNITURE_SIZE (what the layout
// planners space pieces by) and the collision blocker from the piece's Visual_Bounds (what the
// body and the camera meet, see visualBounds.ts), turned with the placement.

import { LANE } from "../../shared/net/games/bowling/lane";
import { footprintFromBounds, rectOfBox, turn } from "./footprint";
import { cellAt } from "./shell";
import type { Blocker, CellId, FurnitureType, Placement, Rect } from "./types";
import { visualBoundsOf } from "./visualBounds";

/** Footprint (w along x, d along z, before rotation) and height of each type, in metres. */
export const FURNITURE_SIZE: Record<FurnitureType, { w: number; d: number; h: number }> = {
  desk: { w: 1.6, d: 0.8, h: 0.75 },
  chair: { w: 0.55, d: 0.55, h: 0.9 },
  monitor: { w: 0.5, d: 0.2, h: 0.45 },
  meetingTable: { w: 2.4, d: 1.2, h: 0.75 },
  sofa: { w: 2.0, d: 0.9, h: 0.8 },
  kitchenCounter: { w: 2.4, d: 0.7, h: 0.9 },
  plant: { w: 0.56, d: 0.56, h: 1.2 },
  receptionDesk: { w: 3.0, d: 0.9, h: 1.1 },
  // An L: a 2.96 m main run along the front, a return on the sitter's left; the chair sits in the notch.
  executiveDesk: { w: 2.96, d: 2.29, h: 0.78 },
  // A 0.9 m cabinet with the screen panel above it (the dashboard plane is WallScreen.tsx's).
  wallScreen: { w: 3.8, d: 0.12, h: 3.0 },
  coffeeTable: { w: 1.2, d: 0.6, h: 0.45 },
  diningTable: { w: 1.6, d: 0.9, h: 0.75 },
  rug: { w: 3.2, d: 2.2, h: 0.012 },
  rugAlt: { w: 3.2, d: 2.2, h: 0.012 },
  armchair: { w: 0.85, d: 0.85, h: 0.8 },
  planter: { w: 1.6, d: 0.5, h: 1.0 },
  tallPlant: { w: 0.82, d: 0.82, h: 2.0 },
  shelf: { w: 1.8, d: 0.4, h: 1.9 },
  booth: { w: 2.1, d: 0.95, h: 1.45 },
  fridge: { w: 0.75, d: 0.7, h: 1.9 },
  whiteboard: { w: 1.8, d: 0.5, h: 1.9 },
  stool: { w: 0.4, d: 0.4, h: 0.75 },
  kiosk: { w: 1.0, d: 0.4, h: 2.1 },
  executiveChair: { w: 0.77, d: 0.79, h: 1.16 },
  // The CEO suite's pieces (models from Poly Haven, see modelKit.ts).
  leatherSofa: { w: 2.04, d: 0.92, h: 0.8 },
  loungeChair: { w: 0.86, d: 1.0, h: 1.0 },
  guestChair: { w: 0.7, d: 0.84, h: 0.86 },
  credenza: { w: 2.0, d: 0.46, h: 0.62 },
  bookcase: { w: 1.25, d: 0.43, h: 1.8 },
  sideTable: { w: 0.5, d: 0.5, h: 0.55 },
  rugLarge: { w: 4.4, d: 3.2, h: 0.014 },
  // The Meeting floor's round table for 12: 5.2 m across, its top at 0.74 m.
  roundTable: { w: 5.2, d: 5.2, h: 0.74 },
  roundCoffeeTable: { w: 1.1, d: 1.1, h: 0.42 },
  meetingChair: { w: 0.7, d: 0.84, h: 0.86 },
  // The Game Room (level 26): see the constants below and gameRoomKit.ts.
  chessTable: { w: 0.72, d: 0.72, h: 0.56 },
  floorLamp: { w: 0.46, d: 0.46, h: 1.62 },
  barStool: { w: 0.42, d: 0.42, h: 0.78 },
  highTable: { w: 0.66, d: 0.66, h: 1.06 },
  oche: { w: 0.92, d: 0.05, h: 0.008 },
  dartboard: { w: 0.64, d: 0.08, h: 2.05 },
  bowlingLane: { w: 1.71, d: 17.75, h: 2.1 },
  ballReturn: { w: 0.54, d: 1.5, h: 0.84 },
  ballRack: { w: 1.32, d: 0.4, h: 0.72 },
  screenStand: { w: 2.8, d: 0.44, h: 2.3 },
  gameScreen: { w: 1.32, d: 0.06, h: 2.02 },
  scoreScreen: { w: 0.88, d: 0.06, h: 1.9 },
  overheadScreen: { w: 1.2, d: 0.12, h: 3.55 },
};

/**
 * The chess table (`chessTable`): the height of its top, one square of its inlaid 8 x 8 board
 * and the wood border round the board. The board's centre is the table's centre.
 */
export const CHESS_TABLE = { top: 0.56, square: 0.055, border: 0.035 } as const;

/**
 * The dartboard (`dartboard`, hung by its back face on a wall): the bull's height, the board's
 * sisal face (its local z; the wire spider stands 4 mm proud of it), the board's radius and the
 * outer edge of the double ring (regulation 170 mm).
 */
export const DARTBOARD = { bullY: 1.73, face: 0.03, radius: 0.2255, double: 0.17 } as const;

/** The oche: a brushed strip set in the floor, its board-side edge on the throw line. */
export const OCHE = { halfWidth: 0.44, depth: 0.05 } as const;

/** A bar stool's seat height. */
export const BAR_STOOL_SEAT_Y = 0.76;

/**
 * The bowling lane (`bowlingLane`) in its frame: one piece from the front of the approach (+z) to
 * the back of the pit (-z), the bowler facing -z. The shared `LANE` gives the lane itself; here:
 * the height of the lane and approach tops above the floor, the capping strip each side, the pin
 * deck past the head pin (to its back edge), the pit and the back wall behind it, and `foulZ`,
 * the foul line's local z.
 */
export const BOWLING = (() => {
  const capping = 0.09;
  const deck = 0.875;
  const pit = 0.75;
  const back = 0.125;
  const depth = LANE.approach + LANE.length + deck + pit + back;
  return {
    surfaceY: 0.03,
    capping,
    deck,
    pit,
    back,
    width: LANE.width + 2 * LANE.gutter + 2 * capping,
    depth,
    foulZ: depth / 2 - LANE.approach,
    /** The masking unit across the lane end: its front face (past the head pin) and its height. */
    masking: { behindHeadPin: 0.98, y0: 0.92, y1: 1.5 },
  } as const;
})();

/** The ball return (`ballReturn`, its hood toward -z): where a returned ball settles on the track. */
export const BALL_RETURN = { settleZ: 0.5, trackY: 0.66 } as const;

/**
 * The fixed game screens: the picture's size, the height of its centre and its face (local z).
 * `game` is the game board by the lift, `score` the darts score beside the board, `overhead` the
 * bowling score above the foul line, `stand` the drawing corner's screen.
 */
export const GAME_SCREENS = {
  game: { w: 1.2, h: 0.675, cy: 1.6, face: 0.03 },
  score: { w: 0.8, h: 0.45, cy: 1.62, face: 0.03 },
  overhead: { w: 1.08, h: 0.6075, cy: 2.55, face: 0.045 },
  stand: { w: 2.4, h: 1.35, cy: 1.38, face: 0.092 },
} as const;

/**
 * A booth (`booth`) in its frame (it faces +z): a two-seat sofa in a high upholstered back and side
 * wings. `seat` is how far forward of the centre a sitter's hips are and the cushion's height;
 * `seats` are the two places along its length.
 */
export const POD = {
  seat: { z: 0.06, y: 0.46 },
  seats: [-0.5, 0.5],
} as const;

/** Triangle budget per type for the code-built kit pieces (rounded edges included). */
export const FURNITURE_TRIANGLES: Record<FurnitureType, number> = {
  armchair: 3000,
  booth: 5500,
  chair: 1950,
  coffeeTable: 1900,
  desk: 1900,
  diningTable: 1150,
  executiveDesk: 1550,
  fridge: 450,
  kiosk: 1150,
  executiveChair: 1950,
  kitchenCounter: 1200,
  meetingTable: 1900,
  monitor: 800,
  plant: 150,
  planter: 500,
  receptionDesk: 2200,
  rug: 50,
  rugAlt: 50,
  shelf: 4900,
  sofa: 1900,
  stool: 150,
  tallPlant: 200,
  wallScreen: 750,
  whiteboard: 3200, // the planning board: frame and castors, ~40 flat cards and strokes
  leatherSofa: 1900,
  loungeChair: 3000,
  guestChair: 3000,
  credenza: 1200,
  bookcase: 4900,
  sideTable: 600,
  rugLarge: 50,
  roundTable: 2500,
  roundCoffeeTable: 600,
  meetingChair: 3000,
  chessTable: 2400,
  floorLamp: 400,
  barStool: 560,
  highTable: 300,
  oche: 20,
  dartboard: 2400,
  bowlingLane: 6000, // 39 boards in three runs, the approach boards, ~40 dots and the pit
  ballReturn: 1550,
  ballRack: 3400, // five 352-triangle balls and their finger holes
  screenStand: 750,
  gameScreen: 380,
  scoreScreen: 380,
  overheadScreen: 540,
};

/**
 * A monitor stands on a desk, a rug lies flat under other pieces, the executive chair sits in the
 * notch of its L-desk (whose footprint already covers it), the oche is set in the floor and the
 * overhead score screen hangs over the lane: none of them blocks anyone.
 */
const NO_FOOTPRINT: ReadonlySet<FurnitureType> = new Set(["monitor", "rug", "rugAlt", "rugLarge", "executiveChair", "oche", "overheadScreen"]);

export type Rot = 0 | 1 | 2 | 3;

/** The yaw a placement is drawn with: its free `yaw`, else its quarter turns. */
export const yawOfPlacement = (p: Pick<Placement, "rot" | "yaw">): number => p.yaw ?? (p.rot * Math.PI) / 2;

/**
 * Nominal footprint of a type centred on (x, z), turned by `rot` quarter turns (or by `yaw`
 * radians, as the axis-aligned box round the turned rectangle).
 */
export function footprintOf(type: FurnitureType, x: number, z: number, rot: Rot, yaw?: number): Rect {
  const { w, d } = FURNITURE_SIZE[type];
  if (yaw !== undefined) {
    const [ax, az] = turn(w / 2, d / 2, yaw);
    const [bx, bz] = turn(w / 2, -d / 2, yaw);
    const hx = Math.max(Math.abs(ax), Math.abs(bx));
    const hz = Math.max(Math.abs(az), Math.abs(bz));
    return { x0: x - hx, z0: z - hz, x1: x + hx, z1: z + hz };
  }
  const [hw, hd] = rot % 2 === 0 ? [w / 2, d / 2] : [d / 2, w / 2];
  return { x0: x - hw, z0: z - hd, x1: x + hw, z1: z + hd };
}

/**
 * Builds a placement. `cell` defaults to the cell containing the position. A free `yaw` (radians)
 * turns the piece by that instead of `rot`, which then only names the nearest quarter turn.
 */
export function place(type: FurnitureType, x: number, z: number, rot: Rot, cell?: CellId, yaw?: number): Placement {
  const found = cell ?? cellAt(x, z);
  if (!found) throw new RangeError(`furniture at (${x}, ${z}) is not in a cell`);
  const out: Placement = {
    type,
    x,
    z,
    rot,
    cell: found,
    footprint: NO_FOOTPRINT.has(type) ? null : footprintOf(type, x, z, rot, yaw),
    height: FURNITURE_SIZE[type].h,
  };
  if (yaw !== undefined) out.yaw = yaw;
  return out;
}

/**
 * The collision blocker of a placement: its Visual_Bounds turned with it (Requirement 20 of the
 * performance spec), or null for the pieces that block nobody (rugs, monitors, the executive
 * chair in the notch of its desk).
 */
export function visualBlocker(p: Placement): Blocker | null {
  if (!p.footprint) return null;
  const v = visualBoundsOf(p.type);
  const box = footprintFromBounds(v, 1, 0, { x: p.x, z: p.z, yaw: yawOfPlacement(p) });
  const { rect, angle } = rectOfBox(box);
  const out: Blocker = { rect, height: v.h, kind: "furniture" };
  if (angle !== undefined) out.angle = angle;
  return out;
}

/** Collision blocks for the placements that have a footprint, in placement order. */
export function furnitureBlockers(placements: readonly Placement[]): Blocker[] {
  const out: Blocker[] = [];
  for (const p of placements) {
    const b = visualBlocker(p);
    if (b) out.push(b);
  }
  return out;
}
