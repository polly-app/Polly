// Shared data shapes of the HQ interior. Pure types: no React, Three.js or DOM imports.
// All coordinates are HQ-local metres: origin at the tower centre, +z toward the plaza (the
// front), +x to the right when facing -z.

export type Rect = { x0: number; z0: number; x1: number; z1: number };

/** Cell `c{col}{row}`: col 0 is -x, row 0 is -z (the back), row 2 is +z (the front). */
export type GridCellId = "c00" | "c10" | "c20" | "c01" | "c21" | "c02" | "c12" | "c22";
/** The named zones of the two special floors (the Amenity floor and the CEO office). */
export type SpecialZoneId = "cafeteria" | "meetingA" | "meetingB" | "gameRoom" | "executive" | "lounge" | "common";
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
  | "lounge";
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
  | "arcadeCabinet"
  | "rug"
  | "rugAlt"
  | "armchair"
  | "planter"
  | "tallPlant"
  | "shelf"
  | "booth"
  | "fridge"
  | "whiteboard"
  | "stool";

/** `L{level}-D{ordinal padded to two digits}`, for example "L3-D07". */
export type DeskId = `L${number}-D${string}`;

export type Placement = {
  type: FurnitureType;
  x: number;
  z: number;
  /** Quarter turns about +y: yaw = rot * PI / 2. */
  rot: 0 | 1 | 2 | 3;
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

/** `partition` marks an interior wall of a special floor that the shell draws as one merged mesh. */
export type Blocker = { rect: Rect; height: number; kind: "wall" | "core" | "furniture"; partition?: true };

export type WalkableData = {
  blockers: Blocker[];
  /** Walkable rectangles outside the wall octagon (the entrance corridor). */
  extensions: Rect[];
};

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
};
