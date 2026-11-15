// Where the lift is on each plate. The Core sits against the back face of the plate (the face
// opposite the lobby doorway), centred on x = 0, with its doors facing +z into the floor. The three
// plates have different back faces, so every lift number is an offset from the plate's Back_Line;
// `liftFrame(level)` gives them for the plate of a level. Pure: no React, Three.js or DOM imports.
//
//        back face (wall line, z = B)
//   +--------------------------------+   Core: x -4..4, z B..B+4.4
//   |        +--------------+        |   Cabin (inside): x -1.5..1.5, z B+0.3..B+3.3
//   |        |    cabin     |        |   Cabin front (the door line): z B+3.5, doors x -0.9..0.9
//   |        +---[ door ]---+        |   Recess in front of the doors: x -2.5..2.5, z B+3.5..B+4.4
//   +--------+              +--------+   Lift_Lobby: the recess and a 1.6 m apron in front of it
//            |   recess     |
//   - - - - -+- - - - - - - +- - - -     (core front, z = B+4.4)

import { WALL_INSET } from "./dimensions";
import { plateFor, type Plate } from "./specialFloors";
import type { Rect } from "./types";

/** Core size: 8.0 m along the back face, 4.4 m deep. */
export const CORE_HALF_W = 4.0;
export const CORE_DEPTH = 4.4;
/** Offsets from the Back_Line. */
const CABIN_Z0 = 0.3;
const CABIN_SIZE = 3.0;
const FRONT_WALL = 0.2;
/** Half the width of the door opening (1.8 m clear), and of the recess in front of the doors. */
export const DOOR_HALF = 0.9;
const RECESS_HALF = 2.5;
/** How far the Lift_Lobby reaches in front of the Core. */
const APRON = 1.6;
/** The aisle kept clear in front of the lift on the special floors, measured from the Core front. */
const AISLE_HALF = 1.5;
const AISLE_LENGTH = 5.0;

export type LiftFrame = {
  /** The Back_Line: z of the plate's back face at the wall line. */
  back: number;
  /** The whole Core block, recess included. */
  core: Rect;
  /** Inside of the cabin, 3.0 x 3.0 m. */
  cabin: Rect;
  /** Z of the cabin's front wall (its outer face): the door line. */
  cabinFrontZ: number;
  doorHalf: number;
  /** The recess in front of the doors, open toward +z. */
  recess: Rect;
  /** The recess and the apron in front of it: kept free and walkable. */
  liftLobby: Rect;
  /** Where the player stands during a ride, facing +z. */
  rideStand: [number, number];
  /** Standing here opens the tablet. */
  cabinZone: Rect;
  /** Kept clear of furniture in front of the lift (special floors). */
  aisle: Rect;
};

/** The Back_Line of a plate. */
export const backLine = (plate: Plate): number => -(plate.half - WALL_INSET);

const frames = new Map<number, LiftFrame>();

/** The lift numbers of a plate. Cached: the same object for the same plate. */
export function liftFrameFor(plate: Plate): LiftFrame {
  const hit = frames.get(plate.index);
  if (hit) return hit;
  const b = backLine(plate);
  const front = b + CORE_DEPTH;
  const cabin: Rect = { x0: -CABIN_SIZE / 2, z0: b + CABIN_Z0, x1: CABIN_SIZE / 2, z1: b + CABIN_Z0 + CABIN_SIZE };
  const cabinFrontZ = cabin.z1 + FRONT_WALL;
  const cz = (cabin.z0 + cabin.z1) / 2;
  const frame: LiftFrame = {
    back: b,
    core: { x0: -CORE_HALF_W, z0: b, x1: CORE_HALF_W, z1: front },
    cabin,
    cabinFrontZ,
    doorHalf: DOOR_HALF,
    recess: { x0: -RECESS_HALF, z0: cabinFrontZ, x1: RECESS_HALF, z1: front },
    liftLobby: { x0: -RECESS_HALF, z0: cabinFrontZ, x1: RECESS_HALF, z1: front + APRON },
    rideStand: [0, cz + 0.5],
    cabinZone: { x0: -1, z0: cz - 1, x1: 1, z1: cz + 1 },
    aisle: { x0: -AISLE_HALF, z0: front, x1: AISLE_HALF, z1: front + AISLE_LENGTH },
  };
  frames.set(plate.index, frame);
  return frame;
}

/** The lift numbers of the plate of `level` (0 to 27). Throws `RangeError` for any other level. */
export const liftFrame = (level: number): LiftFrame => liftFrameFor(plateFor(level));

/** Centre of a rectangle. */
export const centreOf = (r: Rect): [number, number] => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
