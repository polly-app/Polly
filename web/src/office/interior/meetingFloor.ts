// The Meeting floor (HQ level 28, on Plate_0): a named floor built for meetings, and the validator
// that checks it. Pure: no React, Three.js or browser imports. No seed: the layout is fixed.
//
// Out of the lift (the Core at the back, -z) the foyer runs toward the front: a pale terrazzo
// arrival, the meeting sign on the hall's deep green wall ahead, a credenza under it, two lounge
// chairs and plants. The meeting hall fills the front of the plate up to the glass: tall oak slat
// screens split it from the foyer (two doorways either side of the green wall) and from the huddle
// corner to the east; the facade side stays glass. In the middle, the round table for 12 under a
// timber slat ceiling with light coves, one chair at every 30 degrees (the ring turned half a
// step off the screens' axes), the agent's at the head facing Screen 1. Four screens round it: S1 on the green wall, S2 and S3 facing each other on
// white panels in the side screens, S4 on a free-standing white panel by the glass, over a
// credenza. The coffee point sits in the hall's front corner by the glass; the huddle corner, a
// curved sofa and two armchairs round a coffee table by the east glass, outside the hall's east
// screen. A reading
// lounge by the west glass and plants along the walls fill the rest.
//
// Coordinates are HQ-local metres, +z toward the plaza (the front). A piece faces its local +z.
//
// The screens are video walls topped out just under the ceiling: S1 4.1 x 2.31 m (16:9; the
// storey's 3.56 m clear height leaves no room for the plan's 4.8 x 2.7 m), S2 to S4 3.6 x 2.03 m.
// They reach down past the camera discs that later specs float over seated heads, so what stays
// clear is their upper part. Seen from a seat, the disc of the seat across the table sits on the
// line through the table's centre; the seats are turned 15 degrees off the screens' axes, so every
// screen's middle stands between two seats' lines, and the disc across never reaches a screen's
// top third (meetingFloor.test.ts checks it from every person's seat).

import { MEETING_HALL_RECT } from "../../shared/net/meeting";
import { featureBlockers, FEATURE_T, featureWall } from "./featureWalls";
import { FURNITURE_SIZE, furnitureBlockers, place, type Rot } from "./furniture";
import { growRect, insideOctagon, rectContains, rectInsideOctagon, rectsOverlap } from "./geom";
import { liftFrame } from "./liftFrame";
import { clearHeight, columnBlockers, coreBlockers } from "./shell";
import { hangScreen } from "./spaceScreens";
import { MEETING_LEVEL, plateFor } from "./specialFloors";
import type { CellId, Feature, FloorLayout, MeetingScreen, MeetingSeat, Placement, Rect } from "./types";

const rect = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });
const Q = Math.PI / 2;

// --- The hall's frame ------------------------------------------------------------------------

/** Centre of the round table and its radius (5.2 m across). */
export const TABLE = { x: 0, z: 8.0, r: FURNITURE_SIZE.roundTable.w / 2 } as const;
/**
 * The timber slat ceiling hung over the table and its chairs (a raft, shellFinish.ts), with a light
 * cove along all four sides.
 */
export const MEETING_CEILING: Rect = rect(TABLE.x - 3.6, TABLE.z - 3.6, TABLE.x + 3.6, TABLE.z + 3.6);
/** How far a chair's centre is from the table's centre (its front edge tucks under the top). */
export const SEAT_RADIUS = 3.05;
/** Where an agent or a person walks to before sitting: this far from the table's centre, behind the chair. */
export const SEAT_APPROACH_RADIUS = 4.6;
/** Seats round the table, one every 30 degrees. */
export const SEAT_COUNT = 12;
/** The agent's seat: the head of the table, on the S4 side, facing Screen 1 (half a step off its axis). */
export const AGENT_SEAT = 0;

/** The centre lines of the hall's walls: the back screen toward the foyer, the two side screens. */
export const HALL_BACK_Z = 1.0;
export const HALL_SIDE_X = 6.8;
/** The glass line of the plate's front face (the wall octagon). */
const FRONT_Z = 16.9;

/** Slat screens: as tall as the glass partitions (`PARTITION_HEIGHT`), this thick. */
export const SLAT_SCREEN_H = 2.7;
export const SLAT_SCREEN_T = 0.12;
/** The narrowest doorway into the hall the validator accepts (as `MIN_DOORWAY`). */
export const MIN_HALL_DOORWAY = 1.4;

/**
 * The meeting hall: the zone inside the slat screens round the table, up to the glass. Later specs
 * use it for who is in the meeting and what they hear. The rect lives in the shared wire module
 * (`shared/net/meeting.ts`), so the office room checks the same one.
 */
export const MEETING_HALL: Rect = { ...MEETING_HALL_RECT };
/** The hall as the walls make it: inside the slat screens and the green wall, up to the glass (a test checks it is `MEETING_HALL`). */
export const hallFromWalls = (): Rect => rect(-HALL_SIDE_X + SLAT_SCREEN_T / 2, HALL_BACK_Z + FEATURE_T / 2, HALL_SIDE_X - SLAT_SCREEN_T / 2, FRONT_Z);

// --- Heights over the table ------------------------------------------------------------------

/** Top of a seated person's head, metres above the floor. */
export const SEATED_HEAD_TOP = 1.3;
/**
 * A camera disc (spec `meetings`): its size, and the gap between the head and its bottom, which
 * holds the disc's mic and camera marks. Its top stays where the screens were placed around.
 */
export const DISC = { diameter: 0.62, gap: 0.16 } as const;
/** Top of a seated person's camera disc, metres above the floor. */
export const DISC_TOP_SEATED = SEATED_HEAD_TOP + DISC.gap + DISC.diameter;
/**
 * Every screen's bottom edge is at least this high. The screens are big video walls that reach
 * down past the discs' height: what stays clear of the discs is their upper part (see
 * `discCoversScreen`), not their bottom edge.
 */
export const SCREEN_BOTTOM_MIN = 1.15;
/** A seated person's eye, for sightlines. */
export const SEATED_EYE = 1.15;

/** Room left between a screen's top and the ceiling. */
const CEILING_GAP = 0.06;
/** The thin dark edge round a frameless screen's picture. */
export const MEETING_BEZEL = 0.008;

/** Where every screen's picture tops out: just under the ceiling, past its thin edge. */
export const screenTop = (ceiling = clearHeight(MEETING_LEVEL)): number => ceiling - CEILING_GAP - MEETING_BEZEL;
/** S1, the share screen: a 16:9 video wall filling most of the green wall. */
export const S1_SIZE = { width: 4.1, height: (4.1 * 9) / 16 } as const;
/** S2 to S4: as large as their white panels allow, smaller than S1. */
export const SIDE_SIZE = { width: 3.6, height: (3.6 * 9) / 16 } as const;

// --- Seats -----------------------------------------------------------------------------------

/**
 * The angle of seat `id` round the table, from +z (toward S4): half a step (15 degrees) past
 * `id` steps of 30, so no seat sits on a screen's axis.
 */
const seatAngle = (id: number): number => ((id + 0.5) * 2 * Math.PI) / SEAT_COUNT;

/** The 12 places at the table. Seat 0 is the agent's: on the S4 side, facing S1. */
export const MEETING_SEATS: readonly MeetingSeat[] = Array.from({ length: SEAT_COUNT }, (_, id) => {
  const a = seatAngle(id);
  return { id, x: TABLE.x + SEAT_RADIUS * Math.sin(a), z: TABLE.z + SEAT_RADIUS * Math.cos(a), yaw: a + Math.PI, agent: id === AGENT_SEAT };
});

/** The point behind a seat's chair where a walk ends before sitting down. */
export function seatApproach(seat: Pick<MeetingSeat, "id">): [number, number] {
  const a = seatAngle(seat.id);
  return [TABLE.x + SEAT_APPROACH_RADIUS * Math.sin(a), TABLE.z + SEAT_APPROACH_RADIUS * Math.cos(a)];
}

// --- Walls and screens -----------------------------------------------------------------------

/** The S1 wall in the back screen: deep green, full height, between the two doorways. */
const S1_WALL = { x0: -2.35, x1: 2.35 } as const;
/** The doorways from the foyer, either side of the S1 wall. */
const DOOR = 1.6;
/** S2 and S3: centred on the side walls, across from the table's centre. */
const SIDE_SCREEN_Z = TABLE.z;
/** The white panels in the side screens that carry S2 and S3. */
const SIDE_PANEL = 4.2;
/** S4's free-standing white panel: its face toward the table, its width. */
const S4_FACE_Z = 14.2;
const S4_PANEL_W = 4.2;
/** The doorway in the east screen, from the hall to the huddle corner, near the glass. */
const EAST_DOOR = { z0: 12.9, z1: 14.5 } as const;
/** The coffee point's white wall at the front of the west screen, up to the glass. */
const COFFEE_WALL_Z0 = 12.3;

const full = (): number => clearHeight(MEETING_LEVEL);

/** A slat screen on an axis-aligned line, `SLAT_SCREEN_H` tall. */
function slats(ax: number, az: number, bx: number, bz: number): Feature {
  const t = SLAT_SCREEN_T / 2;
  const alongX = Math.abs(bx - ax) >= Math.abs(bz - az);
  return {
    rect: alongX ? rect(Math.min(ax, bx), az - t, Math.max(ax, bx), az + t) : rect(ax - t, Math.min(az, bz), ax + t, Math.max(az, bz)),
    y0: 0,
    y1: SLAT_SCREEN_H,
    finish: "slats",
  };
}

/** The hall's walls: slat screens, the green S1 wall, the white panels, and the screens' bezels. */
function hallWalls(): { features: Feature[]; screens: MeetingScreen[] } {
  const h = full();
  const features: Feature[] = [];
  const screens: MeetingScreen[] = [];
  const x = HALL_SIDE_X;
  const z = HALL_BACK_Z;
  // Back: slats, a doorway, the green wall, a doorway, slats.
  features.push(slats(-x - SLAT_SCREEN_T / 2, z, S1_WALL.x0 - DOOR, z));
  features.push(featureWall(S1_WALL.x0, z, S1_WALL.x1, z, h, "accentMeeting"));
  features.push(slats(S1_WALL.x1 + DOOR, z, x + SLAT_SCREEN_T / 2, z));
  // East: slats up to the S2 panel, the panel, slats to the huddle doorway, slats to the glass.
  const p0 = SIDE_SCREEN_Z - SIDE_PANEL / 2;
  const p1 = SIDE_SCREEN_Z + SIDE_PANEL / 2;
  features.push(slats(x, z, x, p0));
  features.push(featureWall(x, p0, x, p1, h, "plaster"));
  features.push(slats(x, p1, x, EAST_DOOR.z0));
  features.push(slats(x, EAST_DOOR.z1, x, FRONT_Z));
  // West: slats, the S3 panel, slats, and the coffee point's white wall up to the glass.
  features.push(slats(-x, z, -x, p0));
  features.push(featureWall(-x, p0, -x, p1, h, "plaster"));
  features.push(slats(-x, p1, -x, COFFEE_WALL_Z0));
  features.push(featureWall(-x, COFFEE_WALL_Z0, -x, FRONT_Z, h, "plaster"));
  // S4's free-standing panel by the glass, its face toward the table.
  features.push(featureWall(-S4_PANEL_W / 2, S4_FACE_Z + FEATURE_T / 2, S4_PANEL_W / 2, S4_FACE_Z + FEATURE_T / 2, h, "plaster"));

  const top = screenTop(h);
  const hang = (n: MeetingScreen["n"], face: { x: number; z: number }, dir: [number, number], size: { width: number; height: number }) => {
    const { width: w, height: ht } = size;
    const { screen, bezel } = hangScreen(face, dir, w, ht, top - ht / 2, MEETING_BEZEL);
    features.push(bezel);
    screens.push({ id: `L28-M${n}`, n, x: screen.x, y: screen.y, z: screen.z, yaw: screen.yaw, width: w, height: ht });
  };
  hang(1, { x: 0, z: z + FEATURE_T / 2 }, [0, 1], S1_SIZE);
  hang(2, { x: x - FEATURE_T / 2, z: SIDE_SCREEN_Z }, [-1, 0], SIDE_SIZE);
  hang(3, { x: -x + FEATURE_T / 2, z: SIDE_SCREEN_Z }, [1, 0], SIDE_SIZE);
  hang(4, { x: 0, z: S4_FACE_Z }, [0, -1], SIDE_SIZE);
  return { features, screens };
}

/** The four screens, S1 to S4. */
export const MEETING_SCREENS: readonly MeetingScreen[] = hallWalls().screens;

/**
 * The foyer's meeting sign: lettering on the foyer face of the green S1 wall, facing the lift,
 * above the credenza. `y` is its centre above the floor. Static text for now; `meetings` shows the
 * meeting on it.
 */
export const MEETING_SIGN = { x: 0, y: 1.72, z: HALL_BACK_Z - FEATURE_T / 2 - 0.002, yaw: Math.PI, w: 2.6, h: 0.72 } as const;

// --- Furniture -------------------------------------------------------------------------------

function meetingFurniture(): Placement[] {
  const out: Placement[] = [];
  const add = (type: Placement["type"], x: number, z: number, rot: Rot, cell: CellId, yaw?: number) => out.push(place(type, x, z, rot, cell, yaw));
  const T = TABLE;

  // The hall: the round table and its 12 chairs, each facing the table's centre.
  add("roundTable", T.x, T.z, 0, "hall");
  for (const s of MEETING_SEATS) add("meetingChair", s.x, s.z, 0, "hall", s.yaw);
  // S4's credenza, in front of its panel; tall plants in the hall's back corners and by the glass.
  add("credenza", 0, S4_FACE_Z - FURNITURE_SIZE.credenza.d / 2 - 0.03, 2, "hall");
  add("tallPlant", -HALL_SIDE_X + 0.65, HALL_BACK_Z + 0.65, 0, "hall");
  add("tallPlant", HALL_SIDE_X - 0.65, HALL_BACK_Z + 0.65, 0, "hall");
  add("tallPlant", HALL_SIDE_X - 0.65, FRONT_Z - 0.75, 0, "hall");
  add("plant", -2.6, S4_FACE_Z + 0.45, 0, "hall");
  add("plant", 2.6, S4_FACE_Z + 0.45, 0, "hall");

  // The coffee point: a credenza on the white wall at the hall's front corner, a tall plant by the glass.
  add("credenza", -HALL_SIDE_X + FEATURE_T / 2 + FURNITURE_SIZE.credenza.d / 2 + 0.03, 14.0, 1, "coffee");
  add("tallPlant", -HALL_SIDE_X + 0.65, FRONT_Z - 0.75, 0, "coffee");

  // The foyer: a credenza under the sign, a lounge chair either side angled toward the lift, a
  // side table by each, tall plants framing the green wall and plants by the lift.
  add("credenza", 0, HALL_BACK_Z - FEATURE_T / 2 - FURNITURE_SIZE.credenza.d / 2 - 0.03, 2, "foyer");
  add("rug", -4.6, -1.5, 0, "foyer");
  add("armchair", -5.1, -1.2, 0, "foyer", Math.PI - 0.55);
  add("armchair", -3.6, -2.4, 0, "foyer", Math.PI + 0.25);
  add("sideTable", -5.3, -2.7, 0, "foyer");
  add("rug", 4.6, -1.5, 0, "foyer");
  add("armchair", 5.1, -1.2, 0, "foyer", Math.PI + 0.55);
  add("armchair", 3.6, -2.4, 0, "foyer", Math.PI - 0.25);
  add("sideTable", 5.3, -2.7, 0, "foyer");
  add("tallPlant", -1.75, HALL_BACK_Z - 0.55, 0, "foyer");
  add("tallPlant", 1.75, HALL_BACK_Z - 0.55, 0, "foyer");
  add("plant", -3.4, -10.2, 0, "foyer");
  add("plant", 3.4, -10.2, 0, "foyer");

  // The huddle corner, outside the hall's east screen: a curved sofa facing the east glass across a
  // round coffee table, two armchairs on the far side, a plant either side.
  add("rugLarge", 12.4, 9.0, 1, "huddle");
  add("sofa", 11.2, 9.0, 1, "huddle");
  add("roundCoffeeTable", 12.55, 9.0, 0, "huddle");
  add("armchair", 13.95, 8.3, 0, "huddle", -Q - 0.25);
  add("armchair", 13.95, 9.7, 0, "huddle", -Q + 0.25);
  add("tallPlant", 10.6, 11.6, 0, "huddle");
  add("tallPlant", 10.6, 6.0, 0, "huddle");

  // The reading lounge by the west glass: two lounge chairs and a sofa round a coffee table.
  add("rugLarge", -12.2, 2.4, 1, "lounge");
  add("leatherSofa", -10.5, 2.4, 3, "lounge");
  add("coffeeTable", -11.7, 2.4, 1, "lounge");
  add("loungeChair", -13.9, 1.3, 1, "lounge", Q - 0.35);
  add("loungeChair", -13.9, 3.5, 1, "lounge", Q + 0.35);
  add("tallPlant", -15.9, -1.8, 0, "lounge");
  add("tallPlant", -15.9, 6.6, 0, "lounge");

  // Plants along the walls: by the glass either side, and either side of the Core.
  for (const s of [-1, 1]) {
    add("tallPlant", s * 15.9, -8.6, 0, "common");
    add("tallPlant", s * 7.0, -11.6, 0, "common");
    add("planter", s * 9.6, -3.4, 0, "common");
  }
  add("credenza", 15.8, -3.4, 3, "common");
  // Either side of the foyer, a pair of low booths face to face across a coffee table: somewhere to
  // talk while waiting.
  for (const s of [-1, 1]) {
    add("booth", s * 11.6, -8.6, 0, "common");
    add("booth", s * 11.6, -5.4, 2, "common");
    add("coffeeTable", s * 11.6, -7.0, 0, "common");
  }
  // By the west diagonal glass, past the hall: two armchairs angled to the view, a side table.
  add("armchair", -11.0, 10.4, 0, "common", -Q * 0.5 + 0.15);
  add("armchair", -9.4, 12.0, 0, "common", -Q * 0.5 - 0.15);
  add("sideTable", -9.9, 10.6, 0, "common");
  add("tallPlant", -12.6, 12.4, 0, "common");
  add("tallPlant", 8.0, 15.2, 0, "common");
  add("tallPlant", 15.9, 1.2, 0, "common");
  add("tallPlant", -7.8, 15.4, 0, "common");
  return out;
}

// --- Zones -----------------------------------------------------------------------------------

type Zone = FloorLayout["zones"][number];

/** The coffee point's zone: the hall's front corner by the glass (inside `MEETING_HALL`). */
export const COFFEE_ZONE: Rect = rect(-HALL_SIDE_X + 0.1, 12.4, -3.4, FRONT_Z - 0.05);
/** The huddle corner's zone: past the hall's east screen, by the diagonal glass. */
export const HUDDLE_ZONE: Rect = rect(HALL_SIDE_X + 0.2, 4.4, 15.6, 13.6);

const meetingZones = (): Zone[] => [
  { cell: "foyer", type: "arrival", rect: rect(-HALL_SIDE_X, -10.8, HALL_SIDE_X, HALL_BACK_Z - 0.15), approach: [0, -6.0] },
  { cell: "hall", type: "meetingRoom", rect: rect(MEETING_HALL.x0, MEETING_HALL.z0, MEETING_HALL.x1, COFFEE_ZONE.z0 - 0.05), approach: [-3.4, 3.0] },
  { cell: "coffee", type: "bar", rect: COFFEE_ZONE, approach: [-4.2, 13.4] },
  { cell: "huddle", type: "lounge", rect: HUDDLE_ZONE, approach: [8.0, 6.0] },
  { cell: "lounge", type: "lounge", rect: rect(-16.0, -3.0, -HALL_SIDE_X - 0.2, 8.0), approach: [-8.0, 0.0] },
];

// --- Layout ----------------------------------------------------------------------------------

/** The layout of the Meeting floor. */
export function meetingLayout(): FloorLayout {
  const level = MEETING_LEVEL;
  const lift = liftFrame(level);
  const furniture = meetingFurniture();
  const { features } = hallWalls();
  return {
    level,
    seed: 0,
    zones: meetingZones(),
    furniture,
    desks: [],
    walkable: {
      blockers: [
        ...coreBlockers(lift, clearHeight(level)),
        ...columnBlockers(plateFor(level), clearHeight(level)),
        ...featureBlockers(features),
        ...furnitureBlockers(furniture),
      ],
      extensions: [],
    },
    liftLobby: { ...lift.liftLobby },
    features,
    meetingHall: { ...MEETING_HALL },
    meetingSeats: MEETING_SEATS.map((s) => ({ ...s })),
    meetingScreens: MEETING_SCREENS.map((s) => ({ ...s })),
  };
}

// --- Checks ----------------------------------------------------------------------------------

/** Unit vector a screen faces. */
const facing = (s: MeetingScreen): [number, number] => [Math.sin(s.yaw), Math.cos(s.yaw)];

/** Signed angle between two yaws, in (-PI, PI]. */
const angleBetween = (a: number, b: number): number => {
  let d = (a - b) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
};

/** How far a seated person turns from their facing to look at a screen's centre, in radians. */
export function turnToScreen(seat: MeetingSeat, screen: MeetingScreen): number {
  const yaw = Math.atan2(screen.x - seat.x, screen.z - seat.z);
  return Math.abs(angleBetween(yaw, seat.yaw));
}

/** The screens within `max` radians of a seat's facing. */
export const screensInView = (seat: MeetingSeat, screens: readonly MeetingScreen[], max = (70 * Math.PI) / 180): MeetingScreen[] =>
  screens.filter((s) => turnToScreen(seat, s) <= max);

/**
 * The part of a screen's picture kept clear of the disc of the seat across the table: from this
 * share of its height below the top, up.
 */
export const CLEAR_TOP = 1 / 3;

/**
 * Whether the camera disc of seat `other` covers any of a screen's picture between heights `y0`
 * and `y1` (default: its top half), seen from the eye of `seat`. The disc stands over its seat
 * (centre at `DISC_TOP_SEATED - radius`) and turns to face whoever looks, so it is a 0.62 m circle
 * across the sightline. Sampled on a grid over that part of the picture.
 */
export function discCoversScreen(seat: MeetingSeat, other: MeetingSeat, screen: MeetingScreen, y0 = screen.y, y1 = screen.y + screen.height / 2, cols = 41, rows = 9): boolean {
  return discCoverage(seat, other, screen, y0, y1, cols, rows) > 0;
}

/** The share of the samples of a screen's picture between `y0` and `y1` that `other`'s disc covers from `seat`'s eye. */
export function discCoverage(seat: MeetingSeat, other: MeetingSeat, screen: MeetingScreen, y0 = screen.y, y1 = screen.y + screen.height / 2, cols = 41, rows = 9): number {
  const radius = DISC.diameter / 2;
  const centreY = DISC_TOP_SEATED - radius;
  const [fx, fz] = facing(screen);
  // Across the picture: its facing turned a quarter.
  const [ux, uz] = [fz, -fx];
  let covered = 0;
  for (let i = 0; i < cols; i++) {
    const t = (i / (cols - 1) - 0.5) * screen.width;
    const px = screen.x + ux * t;
    const pz = screen.z + uz * t;
    const dx = px - seat.x;
    const dz = pz - seat.z;
    const k = ((other.x - seat.x) * dx + (other.z - seat.z) * dz) / (dx * dx + dz * dz);
    // The disc is not between the eye and the screen.
    if (k <= 0 || k >= 1) continue;
    const side = Math.hypot(seat.x + dx * k - other.x, seat.z + dz * k - other.z);
    if (side >= radius) continue;
    for (let j = 0; j < rows; j++) {
      const y = y0 + ((y1 - y0) * j) / (rows - 1);
      const lineY = SEATED_EYE + (y - SEATED_EYE) * k;
      if (Math.hypot(side, lineY - centreY) < radius) covered += 1;
    }
  }
  return covered / (cols * rows);
}

/** How far in front of a screen the floor is kept clear of anything that reaches its picture. */
export const SCREEN_CLEARANCE = 1.5;

/** The floor in front of a screen, as wide as its picture and `depth` deep. */
export function screenFront(screen: MeetingScreen, depth = SCREEN_CLEARANCE): Rect {
  const [fx, fz] = facing(screen);
  const [ux, uz] = [fz, -fx];
  const hw = screen.width / 2;
  const xs = [screen.x + ux * hw, screen.x - ux * hw, screen.x + ux * hw + fx * depth, screen.x - ux * hw + fx * depth];
  const zs = [screen.z + uz * hw, screen.z - uz * hw, screen.z + uz * hw + fz * depth, screen.z - uz * hw + fz * depth];
  return rect(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
}

/** The seat across the table from `seat`. */
export const seatAcross = (seat: Pick<MeetingSeat, "id">): MeetingSeat => MEETING_SEATS[(seat.id + SEAT_COUNT / 2) % SEAT_COUNT];

/** The widest gap along the back screen's line between the foyer and the hall, in metres. */
export function hallDoorway(layout: FloorLayout): number {
  const z = HALL_BACK_Z;
  const spans = (layout.features ?? [])
    .filter((f) => f.finish !== "display" && f.rect.z0 <= z && f.rect.z1 >= z)
    .map((f) => [Math.max(f.rect.x0, -HALL_SIDE_X), Math.min(f.rect.x1, HALL_SIDE_X)] as const)
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let widest = 0;
  let cursor = -HALL_SIDE_X;
  for (const [a, b] of spans) {
    widest = Math.max(widest, a - cursor);
    cursor = Math.max(cursor, b);
  }
  return Math.max(widest, HALL_SIDE_X - cursor);
}

/**
 * The Meeting floor's own rules, as readable messages (`validateSpecialLayout` adds the shared
 * ones: footprints, zones, reach of the zones' approach points). Seats, zones and screens as the
 * spec asks; every seat's approach reachable through `reach`.
 */
export function validateMeetingLayout(layout: FloorLayout, reach: (targets: readonly (readonly [number, number])[]) => boolean[]): string[] {
  const out: string[] = [];
  const need = (ok: boolean, message: string) => {
    if (!ok) out.push(message);
  };
  const count = (type: Placement["type"], cell?: CellId) => layout.furniture.filter((f) => f.type === type && (cell === undefined || f.cell === cell)).length;
  const zone = (cell: CellId) => layout.zones.find((z) => z.cell === cell);
  const hall = layout.meetingHall;
  const seats = layout.meetingSeats ?? [];
  const screens = layout.meetingScreens ?? [];
  const plate = plateFor(layout.level);

  need(!!hall, "the Meeting floor needs its hall rect");
  need(seats.length === SEAT_COUNT, `the round table needs ${SEAT_COUNT} seats, found ${seats.length}`);
  need(seats.filter((s) => s.agent).length === 1, "exactly one seat is the agent's");
  need(count("roundTable", "hall") === 1, "the hall needs one round table");
  need(count("meetingChair", "hall") === SEAT_COUNT, `the hall needs ${SEAT_COUNT} meeting chairs`);
  need(screens.length === 4 && [1, 2, 3, 4].every((n) => screens.some((s) => s.n === n && s.id === `L28-M${n}`)), "the hall needs Screen 1 to Screen 4");
  for (const s of screens) {
    need(s.y - s.height / 2 >= SCREEN_BOTTOM_MIN - 1e-9, `screen ${s.id}'s bottom is under ${SCREEN_BOTTOM_MIN} m`);
    // Nothing in front of a screen reaches up into its picture.
    const front = screenFront(s);
    for (const p of layout.furniture) {
      if (p.footprint && rectsOverlap(p.footprint, front) && p.height >= s.y - s.height / 2) out.push(`${p.type} at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) stands in front of screen ${s.id}`);
    }
    need(s.y + s.height / 2 <= clearHeight(layout.level), `screen ${s.id} is above the ceiling`);
    if (hall) need(rectContains(growRect(hall, 0.2), s.x, s.z), `screen ${s.id} is not in the hall`);
  }
  // The foyer, the coffee point and the huddle corner.
  need(count("armchair", "foyer") + count("loungeChair", "foyer") >= 2, "the foyer needs two lounge chairs");
  need(count("credenza", "foyer") >= 1, "the foyer needs a credenza");
  need(count("tallPlant", "foyer") + count("plant", "foyer") >= 2, "the foyer needs plants");
  need(count("credenza", "coffee") >= 1 && count("tallPlant", "coffee") >= 1, "the coffee point needs a credenza and a tall plant");
  need(count("sofa", "huddle") >= 1 && count("roundCoffeeTable", "huddle") >= 1, "the huddle corner needs a curved sofa and a round coffee table");
  const coffee = zone("coffee");
  const huddle = zone("huddle");
  if (hall && coffee) need(rectContains(hall, coffee.rect.x0, coffee.rect.z0) && rectContains(hall, coffee.rect.x1, coffee.rect.z1), "the coffee point must be inside the hall");
  if (hall && huddle) need(!rectsOverlap(hall, huddle.rect), "the huddle corner must be outside the hall");
  need(!!zone("foyer") && !!zone("hall"), "the Meeting floor needs its foyer and hall");
  // Walls: slat screens toward the foyer and the huddle corner, a doorway from the foyer.
  const slat = (layout.features ?? []).filter((f) => f.finish === "slats");
  need(slat.some((f) => f.rect.z0 < HALL_BACK_Z && f.rect.z1 > HALL_BACK_Z), "slat screens must split the hall from the foyer");
  need(slat.some((f) => f.rect.x0 < HALL_SIDE_X && f.rect.x1 > HALL_SIDE_X), "slat screens must split the hall from the huddle corner");
  for (const f of slat) need(Math.abs(f.y1 - SLAT_SCREEN_H) < 1e-9, "slat screens are 2.7 m tall");
  const door = hallDoorway(layout);
  need(door >= MIN_HALL_DOORWAY, `the hall's doorway from the foyer is ${door.toFixed(2)} m, under ${MIN_HALL_DOORWAY} m`);
  // Every wall and panel inside the plate; no furniture into a wall.
  for (const f of layout.features ?? []) need(rectInsideOctagon(f.rect, -0.05, plate), `feature ${fmt(f.rect)} lies outside the plate`);
  const walls = layout.walkable.blockers.filter((b) => b.kind === "wall");
  layout.furniture.forEach((p, i) => {
    if (!p.footprint) return;
    for (const w of walls) if (rectsOverlap(p.footprint, w.rect)) out.push(`furniture ${i} (${p.type}) overlaps a wall ${fmt(w.rect)}`);
  });
  // Every seat reachable from the lift, from behind its chair.
  const approaches = seats.map((s) => seatApproach(s));
  approaches.forEach(([x, z], i) => need(insideOctagon(x, z, 0.3, plate), `seat ${i}'s approach is outside the plate`));
  reach(approaches).forEach((ok, i) => need(ok, `seat ${i} cannot be reached from the lift`));
  return out;
}

const fmt = (r: Rect): string => `[${r.x0.toFixed(2)}..${r.x1.toFixed(2)}] x [${r.z0.toFixed(2)}..${r.z1.toFixed(2)}]`;

/** Placement pairs that may overlap: the chairs tuck under the round table's edge. */
export const tucksUnder = (a: Placement, b: Placement): boolean =>
  (a.type === "roundTable" && b.type === "meetingChair") || (a.type === "meetingChair" && b.type === "roundTable");
