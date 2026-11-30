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

/**
 * The bowling lanes (`bowlingLane`): a pair side by side, as in any alley, one piece from the front
 * of the shared approach (+z) to the back of the pits (-z), the bowler facing -z. The shared `LANE`
 * gives each lane; here: the height of the lane and approach tops above the floor, the capping
 * outside each pair edge and the wider division capping between the two lanes, the pin deck past
 * the head pin (to its back edge), the pit and the back wall behind it, `foulZ` (the foul line's
 * local z), and `lanes`, each lane's centre line (local x). Games are played on lane 1 (west,
 * -x); lane 2 stands racked beside it.
 */
export const BOWLING = (() => {
  const capping = 0.12;
  const division = 0.24;
  const deck = 0.875;
  const pit = 0.75;
  const back = 0.125;
  const one = LANE.width + 2 * LANE.gutter;
  const depth = LANE.approach + LANE.length + deck + pit + back;
  const offset = division / 2 + one / 2;
  return {
    surfaceY: 0.03,
    capping,
    division,
    deck,
    pit,
    back,
    width: 2 * one + 2 * capping + division,
    depth,
    foulZ: depth / 2 - LANE.approach,
    lanes: [-offset, offset] as const,
    /** The masking unit across both lane ends: its front face (past the head pin) and its height. */
    masking: { behindHeadPin: 0.98, y0: 0.92, y1: 1.72 },
    /** The pinsetter housing's top above the floor. */
    height: 2.3,
  } as const;
})();

/** The darts bay's wall: black brick, freestanding, the board's cabinet on its face. */
export const DARTS_WALL = { w: 4.2, t: 0.3, h: 3.1 } as const;
/** The lit DARTS sign on the darts wall, over the cabinet: its size and the height of its centre. */
export const DARTS_SIGN = { w: 1.5, h: 0.42, cy: 2.78 } as const;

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
  barStool: { w: 0.44, d: 0.49, h: 1.02 },
  highTable: { w: 0.66, d: 0.66, h: 1.06 },
  oche: { w: 0.92, d: 0.05, h: 0.008 },
  // The board (a model) on a round black surround.
  dartboard: { w: 0.8, d: 0.06, h: 2.14 },
  bowlingLane: { w: BOWLING.width, d: BOWLING.depth, h: BOWLING.height },
  // The ball return with its rack and balls (a model, see modelKit.ts), its hood toward -z.
  ballReturn: { w: 0.7, d: 2.2, h: 0.79 },
  ballRack: { w: 1.32, d: 0.4, h: 0.72 },
  screenStand: { w: 4.0, d: 0.5, h: 2.75 },
  gameScreen: { w: 2.36, d: 0.08, h: 2.45 },
  scoreScreen: { w: 1.4, d: 0.08, h: 2.2 },
  overheadScreen: { w: 1.6, d: 0.12, h: 3.55 },
  // The games that are just for fun: an arcade cabinet, an 8 ft pool table, a foosball table
  // (its rods' handles reach out over both long sides).
  arcade: { w: 0.69, d: 0.68, h: 1.86 },
  poolTable: { w: 1.41, d: 2.49, h: 0.82 },
  foosball: { w: 1.6, d: 1.42, h: 0.88 },
  // The table is 1.525 m wide; the net posts clamp on just outside it.
  pingPong: { w: 1.83, d: 2.74, h: 0.93 },
  airHockey: { w: 1.2, d: 2.13, h: 1.08 },
  neonSign: { w: 3.2, d: 0.08, h: 3.55 },
  // The Game Room v3's models, at their real sizes (scripts/agents/convert_game_room_v3.py).
  jukebox: { w: 1.1, d: 0.89, h: 1.55 },
  pinball: { w: 0.69, d: 1.3, h: 1.92 },
  clawMachine: { w: 0.87, d: 1.07, h: 1.95 },
  dartCabinet: { w: 1.19, d: 0.25, h: 1.03 },
  barCounter: { w: 4.25, d: 1.3, h: 1.08 },
  backBar: { w: 4.41, d: 0.45, h: 2.3 },
  beanBag: { w: 1.04, d: 1.04, h: 0.62 },
  sectionalSofa: { w: 3.82, d: 4.21, h: 0.86 },
  poolLight: { w: 1.25, d: 0.31, h: 1.475 },
  pendantLight: { w: 0.38, d: 0.38, h: 1.25 },
  trackSpot: { w: 0.1, d: 0.13, h: 0.13 },
  trophy: { w: 0.29, d: 0.18, h: 0.42 },
  shoeRack: { w: 1.5, d: 0.57, h: 1.2 },
  // Plants: the footprint is the pot; the leaves spread wider over it.
  plantBanana: { w: 0.6, d: 0.6, h: 2.1 },
  plantPalm: { w: 0.6, d: 0.6, h: 2.4 },
  plantMonstera: { w: 0.55, d: 0.55, h: 1.15 },
  plantFern: { w: 0.5, d: 0.5, h: 0.75 },
  chesterfield: { w: 1.2, d: 1.04, h: 0.78 },
  bookcaseTall: { w: 1.06, d: 0.4, h: 2.0 },
  bookcaseSmall: { w: 1.0, d: 0.38, h: 1.25 },
  bankersLamp: { w: 0.33, d: 0.25, h: 0.42 },
  brassFloorLamp: { w: 0.46, d: 0.46, h: 1.65 },
  antiqueSideTable: { w: 0.75, d: 0.46, h: 0.72 },
  globe: { w: 0.37, d: 0.34, h: 0.5 },
  decanter: { w: 0.28, d: 0.12, h: 0.3 },
  dinerBooth: { w: 1.35, d: 3.07, h: 1.15 },
  sportsBag: { w: 0.62, d: 0.33, h: 0.39 },
  drawingTable: { w: 1.49, d: 1.73, h: 1.6 },
  chalkboard: { w: 1.91, d: 0.76, h: 1.85 },
  dartsWall: { w: DARTS_WALL.w, d: DARTS_WALL.t, h: DARTS_WALL.h },
  // Bottles on the back bar's three open shelves (placed with the back bar, its frame).
  barBottles: { w: 2.82, d: 0.45, h: 1.75 },
  cornerBooth: { w: 2.59, d: 2.59, h: 1.1 },
  easel: { w: 0.89, d: 0.72, h: 1.85 },
  accentChair: { w: 0.7, d: 0.65, h: 0.9 },
  pouf: { w: 0.96, d: 0.96, h: 0.42 },
  paintBrushes: { w: 0.11, d: 0.05, h: 0.21 },
};

/** The back bar's open shelves (back_bar.glb): their tops, and how far they reach across. */
export const BACK_BAR_SHELVES = { y: [0.78, 1.11, 1.43], half: 1.38 } as const;

/** The neon sign's panel: its size and the height of its centre (its rods go up to the ceiling). */
export const NEON_SIGN = { w: 3.0, h: 0.72, cy: 2.78, t: 0.03 } as const;

/**
 * The chess table (`chessTable`): the height of its top, one square of its inlaid 8 x 8 board
 * and the wood border round the board. The board's centre is the table's centre.
 */
export const CHESS_TABLE = { top: 0.56, square: 0.055, border: 0.035 } as const;

/**
 * The dartboard (`dartboard`, hung by its back face on a wall): the bull's height, the board's
 * sisal face (its local z: the surround is 25 mm, the board 32 mm), the board's radius and the
 * outer edge of the double ring (regulation 170 mm), and the black surround's radius.
 */
export const DARTBOARD = { bullY: 1.73, face: 0.027, radius: 0.2255, double: 0.17, surround: 0.4, surroundDepth: 0.025 } as const;

/** The oche: a brushed strip set in the floor, its board-side edge on the throw line. */
export const OCHE = { halfWidth: 0.44, depth: 0.05 } as const;

/** A bar stool's seat height. */
export const BAR_STOOL_SEAT_Y = 0.76;

/**
 * The ball return (`ballReturn`, its hood toward -z): where a returned ball comes out of the hood
 * and settles (the free slot by the hood, measured from the model), and the ball's centre height there.
 */
export const BALL_RETURN = { settleX: 0.113, settleZ: -0.149, mouthZ: -0.42, ballY: 0.46 } as const;

/**
 * The fixed game screens: the picture's size, the height of its centre and its face (local z).
 * `game` is the game board by the lift, `score` the darts score beside the board, `overhead` the
 * bowling score above the foul line, `stand` the drawing corner's screen.
 */
export const GAME_SCREENS = {
  game: { w: 2.2, h: 1.2375, cy: 1.72, face: 0.04 },
  score: { w: 1.28, h: 0.72, cy: 1.75, face: 0.04 },
  overhead: { w: 1.44, h: 0.81, cy: 2.8, face: 0.045 },
  stand: { w: 3.6, h: 2.025, cy: 1.6, face: 0.1 },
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

/** The arcade cabinet's profile seen from its left (z forward, y up), and its screen's corners. */
export const ARCADE = {
  profile: [
    [-0.45, 0], [0.28, 0], [0.28, 0.84], [0.45, 0.9], [0.45, 0.98], [0.2, 1.03], [0.06, 1.55], [0.22, 1.6], [0.22, 1.9], [-0.45, 1.9],
  ] as [number, number][],
  /** The picture: from its bottom edge (z, y) to its top edge, and its width. */
  screen: { bottom: [0.19, 1.06] as [number, number], top: [0.07, 1.52] as [number, number], w: 0.6 },
  /** The marquee's picture over the screen: centre height, size, and its face (z). */
  marquee: { cy: 1.75, h: 0.22, w: 0.68, z: 0.225 },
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
  dartboard: 200, // the surround; the board is a model
  bowlingLane: 15000, // two lanes of 39 boards in three runs, the approach boards, dots, pits, LED strips
  ballReturn: 1550,
  ballRack: 3400, // five 352-triangle balls and their finger holes
  screenStand: 1000,
  gameScreen: 380,
  scoreScreen: 380,
  overheadScreen: 540,
  arcade: 2600,
  poolTable: 6500,
  foosball: 6000,
  pingPong: 3000,
  airHockey: 4000,
  neonSign: 500,
  // Model pieces: the kit draws nothing for them (a plant's pot, at most).
  jukebox: 20,
  pinball: 20,
  clawMachine: 20,
  dartCabinet: 20,
  barCounter: 20,
  backBar: 20,
  beanBag: 20,
  sectionalSofa: 20,
  poolLight: 20,
  pendantLight: 20,
  trackSpot: 20,
  trophy: 20,
  shoeRack: 20,
  plantBanana: 400,
  plantPalm: 400,
  plantMonstera: 400,
  plantFern: 400,
  chesterfield: 20,
  bookcaseTall: 20,
  bookcaseSmall: 20,
  bankersLamp: 20,
  brassFloorLamp: 20,
  antiqueSideTable: 20,
  globe: 20,
  decanter: 20,
  dinerBooth: 20,
  sportsBag: 20,
  drawingTable: 20,
  chalkboard: 20,
  dartsWall: 1200,
  barBottles: 9000,
  cornerBooth: 20,
  easel: 20,
  accentChair: 20,
  pouf: 20,
  paintBrushes: 20,
};

/**
 * A monitor stands on a desk, a rug lies flat under other pieces, the executive chair sits in the
 * notch of its L-desk (whose footprint already covers it), the oche is set in the floor and the
 * overhead score screen hangs over the lane: none of them blocks anyone.
 */
const NO_FOOTPRINT: ReadonlySet<FurnitureType> = new Set([
  "monitor",
  "rug",
  "rugAlt",
  "rugLarge",
  "executiveChair",
  "oche",
  "overheadScreen",
  "neonSign",
  // Hung from the ceiling, hung on a wall, or standing on another piece.
  "poolLight",
  "pendantLight",
  "trackSpot",
  "dartCabinet",
  "trophy",
  "bankersLamp",
  "globe",
  "decanter",
  "sportsBag",
  "barBottles",
  "paintBrushes",
]);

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
