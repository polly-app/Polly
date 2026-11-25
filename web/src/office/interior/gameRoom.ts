// The Game Room (HQ level 26): where every station, seat and game screen is. Pure, and the games'
// only source of positions (specs game-room-server and game-room-play): the chess tables, the
// darts board and its throw line, the bowling lanes' frame, the drawing corner and the game board.
// `GAME_ROOM_PLAN` holds the numbers the floor's layout (`amenityFurniture` in specialLayout.ts)
// places the pieces by, so moving a piece moves its station.
//
// The room is one open floor on Plate_0 (34 m across): out of the lift, the bowling lanes run along
// the east glass toward the front, the darts board hangs on the Core's west face, the chess lounge
// and the drawing corner's big screen are along the west glass, the pool table, the foosball table
// and the arcade cabinets are between the Core and the lanes, and the snack bar is at the front.
//
// Coordinates are HQ-local metres, +z toward the plaza. A yaw is radians about +y, 0 facing +z
// (a direction (sin yaw, cos yaw)), as for the furniture.

import { DRAW_CORNER_RECT } from "../../shared/net/games/draw/corner";
import { LANE } from "../../shared/net/games/bowling/lane";
import { ARCADE, BALL_RETURN, BOWLING, CHESS_TABLE, DARTBOARD, FURNITURE_SIZE, GAME_SCREENS, NEON_SIGN, OCHE } from "./furniture";
import { liftFrame } from "./liftFrame";
import { FEATURE_T } from "./featureWalls";
import { AMENITY_LEVEL } from "./specialFloors";

export { DRAW_CORNER_RECT };

/**
 * A fixed screen: centre, the direction it faces (yaw, radians, 0 faces +z), size in metres, and
 * how far its top leans back (radians, an arcade screen), 0 if upright.
 */
export type ScreenPose = { id: string; x: number; y: number; z: number; yaw: number; w: number; h: number; tilt?: number };
export type SeatPose = { x: number; z: number; yaw: number; seatY: number };

export type ChessStation = {
  id: "chess1" | "chess2";
  /** Board centre on the table top, and the yaw from white's side to black's side. */
  board: { x: number; y: number; z: number; yaw: number; square: number };
  /** [white's chair, black's chair]. */
  seats: [SeatPose, SeatPose];
  /** Stand here to get the join prompt. */
  prompt: { x: number; z: number; r: number };
};

export type GameRoomLayout = {
  chess: [ChessStation, ChessStation];
  darts: {
    /** Board centre (the bull) and the direction it faces. Board radius in metres (outer double 0.170). */
    board: { x: number; y: number; z: number; yaw: number };
    /** The throw line: its centre and the yaw toward the board. */
    oche: { x: number; z: number; yaw: number; halfWidth: number };
    score: ScreenPose; // id "L26-DARTS"
    prompt: { x: number; z: number; r: number };
  };
  bowling: {
    /** Lane frame (the lane games are played on): the foul line's centre, and the unit vector down the lane (toward the pins). */
    foul: { x: number; z: number };
    down: { x: number; z: number };
    /** Lane length foul line to head pin, in metres (shared `LANE` must match). */
    length: number;
    /** Floor height of the lane top above the floor slab (0 if flush). */
    surfaceY: number;
    approach: { x0: number; z0: number; x1: number; z1: number };
    score: ScreenPose; // id "L26-BOWL", over lane 1
    /** Over lane 2: the day's board. */
    board: ScreenPose; // id "L26-BOWL2"
    /** The picture on the masking unit across both lane ends. */
    mask: ScreenPose; // id "L26-MASK"
    /** Where a returned ball comes out of the hood and where it settles, and its centre height. */
    ballReturn: { x: number; z: number; mouthZ: number; y: number; yaw: number };
    /** Lane 2's foul line: it stands racked, never played. */
    other: { x: number; z: number };
    prompt: { x: number; z: number; r: number };
  };
  draw: {
    rect: { x0: number; z0: number; x1: number; z1: number }; // = DRAW_CORNER_RECT
    screen: ScreenPose; // id "L26-DRAW"
  };
  board: ScreenPose; // id "L26-G1", the game board on the Core's east face
  /** The arcade cabinets' pictures: each one's screen and its marquee (just for fun, no station). */
  arcade: { screen: ScreenPose; marquee: ScreenPose }[];
  /** The neon sign over the walk from the lift: its two faces (toward the lift, toward the room). */
  signs: [ScreenPose, ScreenPose];
};

const Q = Math.PI / 2;

/**
 * The Core's side faces, each clad in a painted feature wall (`FEATURE_T` thick): the darts wall
 * on the west face (deep green), the game board's on the east face (slate blue). x of each wall's
 * outer face, and the faces' z range.
 */
export const coreSides = (): { west: number; east: number; z0: number; z1: number } => {
  const { core } = liftFrame(AMENITY_LEVEL);
  return { west: core.x0 - FEATURE_T, east: core.x1 + FEATURE_T, z0: core.z0, z1: core.z1 };
};

/**
 * Where the floor's game pieces stand. The lane pair's centre line `x`, its back edge `backZ` a
 * little inside the north-east chamfer; lane 1 (the one games use) is the west one, nearer the
 * room. The dartboard hangs on the Core's west face at `z`, its score screen beside it, the oche
 * 2.37 m out. The chess tables stand along the west glass, black north and white south across
 * each board. The drawing corner's screen stands by the west glass facing east, its seats facing
 * it. The game board hangs on the Core's east face.
 */
export const GAME_ROOM_PLAN = {
  chess: { x: [-14.0, -10.8] as const, z: -5.6, seat: 0.86 },
  darts: { z: -15.15, throw: 2.37, scoreZ: -13.3 },
  bowling: { x: 12.2, backZ: -12.72, returnZ: 13.05, screenAhead: 0.75 },
  draw: { screenX: -15.95, z: 5.0 },
  board: { z: -14.7 },
  arcade: { x: [5.3, 6.25, 7.2, 8.15] as const, z: -16.35 },
  sign: { x: 0, z: -6.6 },
} as const;

/** Armchair seats: the sitter's hips a little forward of the chair's centre, at this height. */
export const ARMCHAIR_SEAT = { forward: 0.08, y: 0.44 } as const;

/** The placement points derived from the plan, shared with the layout. */
export function gameRoomPieces() {
  const P = GAME_ROOM_PLAN;
  const core = coreSides();
  const half = FURNITURE_SIZE.dartboard.d / 2;
  // The board faces west (-x): its back face on the Core, its face DARTBOARD.face out from its centre.
  const boardX = core.west - half;
  const boardFace = boardX - DARTBOARD.face;
  const ocheLine = boardFace - P.darts.throw;
  const laneZ = P.bowling.backZ + BOWLING.depth / 2;
  return {
    chessTables: P.chess.x.map((x) => ({ x, z: P.chess.z })),
    /** The dartboard's placement centre (its back face on the Core), its face and the throw line. */
    dartboard: { x: boardX, z: P.darts.z, face: boardFace },
    oche: { x: ocheLine - OCHE.depth / 2, z: P.darts.z, line: ocheLine },
    scoreScreen: { x: core.west - FURNITURE_SIZE.scoreScreen.d / 2, z: P.darts.scoreZ },
    lane: { x: P.bowling.x, z: laneZ },
    overheadScreens: BOWLING.lanes.map((dx) => ({ x: P.bowling.x + dx, z: laneZ + BOWLING.foulZ + P.bowling.screenAhead })),
    ballReturn: { x: P.bowling.x, z: P.bowling.returnZ },
    screenStand: { x: P.draw.screenX, z: P.draw.z },
    gameScreen: { x: core.east + FURNITURE_SIZE.gameScreen.d / 2, z: P.board.z },
  };
}

const station = (id: ChessStation["id"], x: number, z: number): ChessStation => {
  const s = GAME_ROOM_PLAN.chess.seat - ARMCHAIR_SEAT.forward;
  return {
    id,
    // White sits on +z (south) and looks north: from white's side to black's is -z.
    board: { x, y: CHESS_TABLE.top, z, yaw: Math.PI, square: CHESS_TABLE.square },
    seats: [
      { x, z: z + s, yaw: Math.PI, seatY: ARMCHAIR_SEAT.y },
      { x, z: z - s, yaw: 0, seatY: ARMCHAIR_SEAT.y },
    ],
    // East of the table, between the two armchairs: where a watcher or a joiner stands.
    prompt: { x: x + 1.3, z, r: 1.1 },
  };
};

/** Where every station, seat and game screen of the Game Room is. */
export function gameRoomLayout(): GameRoomLayout {
  const P = GAME_ROOM_PLAN;
  const at = gameRoomPieces();
  const [a, b] = at.chessTables;
  const half = LANE.width / 2 + LANE.gutter;
  const score = GAME_SCREENS.score;
  const over = GAME_SCREENS.overhead;
  const stand = GAME_SCREENS.stand;
  const game = GAME_SCREENS.game;
  const foulZ = at.lane.z + BOWLING.foulZ;
  const [l1, l2] = BOWLING.lanes.map((dx) => P.bowling.x + dx);
  const [s1, s2] = at.overheadScreens;
  const m = BOWLING.masking;
  const maskZ = foulZ - LANE.length - m.behindHeadPin;
  return {
    chess: [station("chess1", a.x, a.z), station("chess2", b.x, b.z)],
    darts: {
      board: { x: at.dartboard.face, y: DARTBOARD.bullY, z: P.darts.z, yaw: -Q },
      oche: { x: at.oche.line, z: P.darts.z, yaw: Q, halfWidth: OCHE.halfWidth },
      score: { id: "L26-DARTS", x: at.scoreScreen.x - score.face, y: score.cy, z: P.darts.scoreZ, yaw: -Q, w: score.w, h: score.h },
      prompt: { x: at.oche.line - 0.4, z: P.darts.z, r: 0.8 },
    },
    bowling: {
      foul: { x: l1, z: foulZ },
      down: { x: 0, z: -1 },
      length: LANE.length,
      surfaceY: BOWLING.surfaceY,
      approach: { x0: l1 - half, z0: foulZ, x1: l1 + half, z1: foulZ + LANE.approach },
      score: { id: "L26-BOWL", x: s1.x, y: over.cy, z: s1.z + over.face, yaw: 0, w: over.w, h: over.h },
      board: { id: "L26-BOWL2", x: s2.x, y: over.cy, z: s2.z + over.face, yaw: 0, w: over.w, h: over.h },
      mask: { id: "L26-MASK", x: P.bowling.x, y: (m.y0 + m.y1) / 2, z: maskZ, yaw: 0, w: BOWLING.width - 0.16, h: m.y1 - m.y0 - 0.1 },
      ballReturn: { x: at.ballReturn.x + BALL_RETURN.settleX, z: at.ballReturn.z + BALL_RETURN.settleZ, mouthZ: at.ballReturn.z + BALL_RETURN.mouthZ, y: BALL_RETURN.ballY, yaw: 0 },
      other: { x: l2, z: foulZ },
      prompt: { x: l1, z: foulZ + 2.0, r: 1.0 },
    },
    draw: {
      rect: DRAW_CORNER_RECT,
      // The stand faces +x (a quarter turn): its face is its local +z.
      screen: { id: "L26-DRAW", x: at.screenStand.x + stand.face, y: stand.cy, z: at.screenStand.z, yaw: Q, w: stand.w, h: stand.h },
    },
    // On the Core's east face, facing east.
    board: { id: "L26-G1", x: at.gameScreen.x + game.face, y: game.cy, z: P.board.z, yaw: Q, w: game.w, h: game.h },
    arcade: P.arcade.x.map((x, i) => {
      const [b0, b1] = [ARCADE.screen.bottom, ARCADE.screen.top];
      const tilt = Math.atan2(b0[0] - b1[0], b1[1] - b0[1]);
      const len = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]);
      const m = ARCADE.marquee;
      return {
        screen: { id: `L26-ARC${i + 1}`, x, y: (b0[1] + b1[1]) / 2, z: P.arcade.z + (b0[0] + b1[0]) / 2, yaw: 0, w: ARCADE.screen.w, h: len, tilt },
        marquee: { id: `L26-ARC${i + 1}M`, x, y: m.cy, z: P.arcade.z + m.z, yaw: 0, w: m.w, h: m.h },
      };
    }),
    signs: ([Math.PI, 0] as const).map((yaw) => ({
      id: yaw ? "L26-SIGN-N" : "L26-SIGN-S",
      x: P.sign.x,
      y: NEON_SIGN.cy,
      z: P.sign.z + Math.cos(yaw) * (NEON_SIGN.t / 2),
      yaw,
      w: NEON_SIGN.w,
      h: NEON_SIGN.h,
    })) as [ScreenPose, ScreenPose],
  };
}

/** The station prompts and screens, for the validator: [name, x, z]. */
export function gameRoomPrompts(g: GameRoomLayout = gameRoomLayout()): [string, number, number][] {
  return [
    ...g.chess.map((c): [string, number, number] => [c.id, c.prompt.x, c.prompt.z]),
    ["darts", g.darts.prompt.x, g.darts.prompt.z],
    ["bowling", g.bowling.prompt.x, g.bowling.prompt.z],
  ];
}

export const gameRoomScreens = (g: GameRoomLayout = gameRoomLayout()): ScreenPose[] => [g.darts.score, g.bowling.score, g.bowling.board, g.bowling.mask, g.draw.screen, g.board];
