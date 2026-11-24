// The Game Room (HQ level 26): where every station, seat and game screen is. Pure, and the games'
// only source of positions (specs game-room-server and game-room-play): the chess tables, the
// darts board and its throw line, the bowling lane's frame, the drawing corner and the game board
// by the lift. `GAME_ROOM_PLAN` holds the numbers the floor's layout (`amenityFurniture` in
// specialLayout.ts) places the pieces by, so moving a piece moves its station.
//
// Coordinates are HQ-local metres, +z toward the plaza. A yaw is radians about +y, 0 facing +z
// (a direction (sin yaw, cos yaw)), as for the furniture.

import { DRAW_CORNER_RECT } from "../../shared/net/games/draw/corner";
import { LANE } from "../../shared/net/games/bowling/lane";
import { FEATURE_T } from "./featureWalls";
import { BALL_RETURN, BOWLING, CHESS_TABLE, DARTBOARD, FURNITURE_SIZE, GAME_SCREENS, OCHE } from "./furniture";
import { liftFrame } from "./liftFrame";
import { CORE_CLADDING } from "./shell";
import { AMENITY_LEVEL } from "./specialFloors";

export { DRAW_CORNER_RECT };

/** A fixed screen: centre, the direction it faces (yaw, radians, 0 faces +z), size in metres. */
export type ScreenPose = { id: string; x: number; y: number; z: number; yaw: number; w: number; h: number };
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
    /** Lane frame: the foul line's centre, and the unit vector down the lane (toward the pins). */
    foul: { x: number; z: number };
    down: { x: number; z: number };
    /** Lane length foul line to head pin, in metres (shared `LANE` must match). */
    length: number;
    /** Floor height of the lane top above the floor slab (0 if flush). */
    surfaceY: number;
    approach: { x0: number; z0: number; x1: number; z1: number };
    score: ScreenPose; // id "L26-BOWL"
    ballReturn: { x: number; z: number; yaw: number }; // where the ball comes up and settles
    rack: { x: number; z: number; yaw: number };
    prompt: { x: number; z: number; r: number };
  };
  draw: {
    rect: { x0: number; z0: number; x1: number; z1: number }; // = DRAW_CORNER_RECT
    screen: ScreenPose; // id "L26-DRAW"
  };
  board: ScreenPose; // id "L26-G1", the game board by the lift
};

/** The green cross wall between the chess and darts rooms: its line (z = 0) and its south face. */
const CROSS_WALL_SOUTH = FEATURE_T / 2;

/** The Core's front face where the game board hangs: on the oak slats of its east flank. */
const coreFace = (): number => liftFrame(AMENITY_LEVEL).core.z1 + CORE_CLADDING.depth;

/**
 * Where the floor's game pieces stand. The chess tables sit on the chess room's centre line
 * between the north glass and the green wall, an armchair either side across the board (black
 * north, white south). The dartboard hangs on the green wall's south face, the oche 2.37 m out
 * from its face. The lane runs front to back along the east glass, its foul line `foulZ`, the
 * ball return and the rack west of the approach. The drawing corner's screen stands on the
 * corner's west side facing east, its seats facing it, so the walk from the lift to the snack bar
 * passes behind the seats, never between them and the screen.
 */
export const GAME_ROOM_PLAN = {
  chess: { x: [-11.8, -9.0] as const, z: -2.7, seat: 0.86 },
  darts: { x: -11.2, wallZ: CROSS_WALL_SOUTH, throw: 2.37, scoreX: -9.9 },
  bowling: { x: 11.0, foulZ: 5.0, returnAt: [9.65, 8.0] as const, rackAt: [9.65, 9.6] as const, screenZ: 4.92 },
  draw: { screenX: -4.85, z: 0.8 },
  board: { x: 3.25 },
} as const;

/** Armchair seats: the sitter's hips a little forward of the chair's centre, at this height. */
export const ARMCHAIR_SEAT = { forward: 0.08, y: 0.44 } as const;

/** The placement points derived from the plan, shared with the layout. */
export function gameRoomPieces() {
  const P = GAME_ROOM_PLAN;
  const boardFaceZ = P.darts.wallZ + FURNITURE_SIZE.dartboard.d / 2 + DARTBOARD.face;
  const ocheLine = boardFaceZ + P.darts.throw;
  return {
    chessTables: P.chess.x.map((x) => ({ x, z: P.chess.z })),
    /** The dartboard's placement centre (its back face on the wall), its face and the throw line. */
    dartboard: { x: P.darts.x, z: P.darts.wallZ + FURNITURE_SIZE.dartboard.d / 2, face: boardFaceZ },
    oche: { x: P.darts.x, z: ocheLine + OCHE.depth / 2, line: ocheLine },
    scoreScreen: { x: P.darts.scoreX, z: P.darts.wallZ + FURNITURE_SIZE.scoreScreen.d / 2 },
    lane: { x: P.bowling.x, z: P.bowling.foulZ - BOWLING.foulZ },
    overheadScreen: { x: P.bowling.x, z: P.bowling.screenZ },
    ballReturn: { x: P.bowling.returnAt[0], z: P.bowling.returnAt[1] },
    ballRack: { x: P.bowling.rackAt[0], z: P.bowling.rackAt[1] },
    screenStand: { x: P.draw.screenX, z: P.draw.z },
    gameScreen: { x: P.board.x, z: coreFace() + FURNITURE_SIZE.gameScreen.d / 2 },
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
  return {
    chess: [station("chess1", a.x, a.z), station("chess2", b.x, b.z)],
    darts: {
      board: { x: P.darts.x, y: DARTBOARD.bullY, z: at.dartboard.face, yaw: 0 },
      oche: { x: P.darts.x, z: at.oche.line, yaw: Math.PI, halfWidth: OCHE.halfWidth },
      score: { id: "L26-DARTS", x: P.darts.scoreX, y: score.cy, z: at.scoreScreen.z + score.face, yaw: 0, w: score.w, h: score.h },
      prompt: { x: P.darts.x, z: at.oche.line + 0.4, r: 0.8 },
    },
    bowling: {
      foul: { x: P.bowling.x, z: P.bowling.foulZ },
      down: { x: 0, z: -1 },
      length: LANE.length,
      surfaceY: BOWLING.surfaceY,
      approach: { x0: P.bowling.x - half, z0: P.bowling.foulZ, x1: P.bowling.x + half, z1: P.bowling.foulZ + LANE.approach },
      score: { id: "L26-BOWL", x: P.bowling.x, y: over.cy, z: at.overheadScreen.z + over.face, yaw: 0, w: over.w, h: over.h },
      ballReturn: { x: at.ballReturn.x, z: at.ballReturn.z + BALL_RETURN.settleZ, yaw: 0 },
      rack: { x: at.ballRack.x, z: at.ballRack.z, yaw: Math.PI / 2 },
      prompt: { x: P.bowling.x, z: P.bowling.foulZ + 2.0, r: 1.0 },
    },
    draw: {
      rect: DRAW_CORNER_RECT,
      // The stand faces +x (a quarter turn): its face is its local +z.
      screen: { id: "L26-DRAW", x: at.screenStand.x + stand.face, y: stand.cy, z: at.screenStand.z, yaw: Math.PI / 2, w: stand.w, h: stand.h },
    },
    board: { id: "L26-G1", x: P.board.x, y: game.cy, z: at.gameScreen.z + game.face, yaw: 0, w: game.w, h: game.h },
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

export const gameRoomScreens = (g: GameRoomLayout = gameRoomLayout()): ScreenPose[] => [g.darts.score, g.bowling.score, g.draw.screen, g.board];
