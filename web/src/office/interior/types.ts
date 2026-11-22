// Shared data shapes of the HQ interior. Pure types: no React, Three.js or DOM imports.
// All coordinates are HQ-local metres: origin at the tower centre, +z toward the plaza (the
// front), +x to the right when facing -z.

export type Rect = { x0: number; z0: number; x1: number; z1: number };

/**
 * Cell `c{col}{row}`: col 0 is -x, row 0 is -z (the back, where the lift is), row 2 is +z (the
 * front). `c10` holds the Core and the lift lobby; `c11` is the centre square.
 */
export type GridCellId = "c00" | "c10" | "c20" | "c01" | "c11" | "c21" | "c02" | "c12" | "c22";
/** The named zones of the two special floors (the Amenity floor and the CEO office). */
export type SpecialZoneId =
  | "cafeteria"
  | "meetingA"
  | "meetingB"
  | "gameRoom"
  | "executive"
  | "lounge"
  | "boardroom"
  | "library"
  | "assistant"
  | "bar"
  | "common"
  // A department tower's floors (deptLayouts.ts).
  | "review"
  | "studio"
  | "worktable"
  | "reception";
export type CellId = GridCellId | SpecialZoneId;
export type ZoneType =
  | "open"
  | "kitchen"
  | "meeting"
  | "deskPod"
  | "cafeteria"
  | "meetingRoom"
  | "gameRoom"
  | "executive"
  | "lounge"
  | "focus"
  | "library"
  | "arrival"
  | "commons"
  | "bar";
export type FurnitureType =
  | "desk"
  | "chair"
  | "monitor"
  | "meetingTable"
  | "sofa"
  | "kitchenCounter"
  | "plant"
  | "receptionDesk"
  | "executiveDesk"
  | "wallScreen"
  | "coffeeTable"
  | "diningTable"
  | "gameTable"
  | "rug"
  | "rugAlt"
  | "armchair"
  | "planter"
  | "tallPlant"
  | "shelf"
  | "booth"
  | "fridge"
  | "whiteboard"
  | "stool"
  | "kiosk"
  | "executiveChair"
  | "leatherSofa"
  | "loungeChair"
  | "guestChair"
  | "credenza"
  | "bookcase"
  | "sideTable"
  | "rugLarge";

/** `L{level}-D{ordinal padded to two digits}`, for example "L3-D07". */
export type DeskId = `L${number}-D${string}`;

export type Placement = {
  type: FurnitureType;
  x: number;
  z: number;
  /** Quarter turns about +y: yaw = rot * PI / 2. */
  rot: 0 | 1 | 2 | 3;
  /** A free turn about +y in radians, used instead of `rot` when set (an armchair angled in). */
  yaw?: number;
  cell: CellId;
  /** Null for items that sit on another item (a monitor on a desk). */
  footprint: Rect | null;
  height: number;
};

export type Desk = {
  id: DeskId;
  ordinal: number;
  cell: CellId;
  x: number;
  z: number;
  rot: 0 | 1 | 2 | 3;
  /** Chair centre. */
  seat: [number, number];
  /** A point 0.9 m behind the chair, where an agent stands before sitting. */
  approach: [number, number];
  /** Yaw of a seated person, radians. */
  facing: number;
};

/**
 * Something the body and the camera cannot pass: an axis-aligned `rect` from the floor up to
 * `height`. With `angle` (radians about +y, counter-clockwise seen from above as for a yaw) the
 * rectangle is turned about its own centre: its unturned size is `rect`'s.
 *
 * `partition` marks an interior wall that the shell draws as one merged mesh; `glass` draws it as
 * a framed glass wall (every partition is glass).
 */
export type Blocker = { rect: Rect; height: number; kind: "wall" | "core" | "furniture"; partition?: true; glass?: true; angle?: number };

/**
 * A place where an agent can spend time away from their desk: a seat on a sofa, an armchair or a
 * meeting chair (`sit`), or a spot at the kitchen counter or by a whiteboard (`stand`). `yaw` is
 * the way the person faces; `seatY` is the seat height for `sit`.
 */
export type Spot = {
  x: number;
  z: number;
  yaw: number;
  pose: "sit" | "stand";
  cell: CellId;
  seatY?: number;
  /** A walkable point next to the spot, where an agent's walk ends before it sits or stands. */
  approach: [number, number];
  /**
   * For a seat that is not entered from the front (a guest chair across a desk): the point beside
   * it where the agent stands, turns and steps across into the seat.
   */
  stand?: [number, number];
};

/**
 * A quiet corner where two people sit face to face across a low table: the user and an agent
 * talking (office/talk). Both seats are `sit` spots that can be reached from the lift.
 */
export type TalkNook = { cell: CellId; seats: [Spot, Spot] };

/**
 * The finish of a feature wall: the accent paint of a room kind (the meeting rooms' deep green,
 * the kitchens' terracotta, the lobby's slate blue), or the black glass of a wall display.
 */
export type FeatureFinish = "accentMeeting" | "accentKitchen" | "accentLobby" | "display";

/**
 * A feature wall, or a display hung on one: an axis-aligned box from `y0` to `y1` above the floor,
 * drawn by the shell. A feature wall either clads a glass partition (it encloses it, so the room
 * reads as a solid painted end wall) or stands free; its blocker is in `walkable` like any wall's.
 */
export type Feature = { rect: Rect; y0: number; y1: number; finish: FeatureFinish };

export type WalkableData = {
  blockers: Blocker[];
  /** Walkable rectangles outside the wall octagon (the entrance corridor). */
  extensions: Rect[];
};

/**
 * A Pages screen (the big screens the Pages feature fills): its id on the floor, the centre of its
 * picture (building-local, `y` above the floor), its size and the way it faces (a plane facing +z
 * at yaw 0). It hangs on a free-standing wall in `features`, with its bezel.
 */
export type PageScreen = { id: `L${number}-P${number}`; x: number; y: number; z: number; w: number; h: number; yaw: number };

/** The Layout_Result of one floor. */
export type FloorLayout = {
  level: number;
  seed: number;
  /** 8 grid zones on the lobby and the office floors; the named zones on the special floors. */
  zones: { cell: CellId; type: ZoneType; rect: Rect; approach?: [number, number] }[];
  furniture: Placement[];
  desks: Desk[];
  walkable: WalkableData;
  liftLobby: Rect;
  /** Where idle agents go: seats and standing spots, each reachable from the Lift_Lobby. */
  spots?: Spot[];
  /** Painted feature walls and wall displays (see `Feature`). */
  features?: Feature[];
  /** Office floors: the talk nook beside each desk pod. */
  nooks?: TalkNook[];
  /** Office and studio floors: the Pages screens (two by the desk pods; one facing a studio's wall). */
  pageScreens?: PageScreen[];
};
