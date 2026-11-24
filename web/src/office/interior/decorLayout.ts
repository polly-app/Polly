// Where the decorative props of a floor go: pendant lamps over the tables and the reception,
// framed art and a clock on the walls of the Core, vases and a plant on the reception counter.
// Pure: no React, Three.js or DOM imports. Props block nobody (they hang above heads or sit on
// walls and tops).
//
// Coordinates are HQ-local; `y` is the height above the floor of the level of the prop's bottom.

import { hangPhotos } from "./artPhotos";
import { liftFrame } from "./liftFrame";
import type { DecorName } from "./modelKit";
import { clearHeight, CORE_CLADDING } from "./shell";
import { FEATURE_T } from "./featureWalls";
import { HALL_SIDE_X, TABLE } from "./meetingFloor";
import { AMENITY_LEVEL, CEO_LEVEL, isSpecialLevel, MEETING_LEVEL } from "./specialFloors";
import type { FloorLayout, FurnitureType } from "./types";

export type DecorProp = { name: DecorName; x: number; y: number; z: number; yaw: number };
/** A pendant's cord: from the top of its lamp up to the ceiling. */
export type Cord = { x: number; z: number; y0: number; y1: number };

/**
 * How far a wall piece (art, the clock) stands off the surface it hangs on. Wall pieces hang from
 * their back face (`mount: "wall"` in DECOR_SPECS), so this gap is all that separates them.
 */
export const WALL_GAP = 0.005;

/** Height of the bottom of a pendant's globe above the floor, and the lamp's height. */
export const PENDANT_LOW = 1.95;
export const PENDANT_H = 0.62;

/** Pendants over each kind of table, at (x, z) in its own frame, metres from its centre. */
const PENDANTS: Partial<Record<FurnitureType, [number, number][]>> = {
  // Meeting tables have an oval ring pendant instead (RingPendants.tsx).
  diningTable: [[0, 0]],
  receptionDesk: [[-0.8, 0], [0.8, 0]],
  // Over the main run of the L-desk.
  executiveDesk: [[-0.7, 0.62], [0.7, 0.62]],
};

const COS = [1, 0, -1, 0] as const;
const SIN = [0, 1, 0, -1] as const;

export function selectDecor(layout: FloorLayout): { props: DecorProp[]; cords: Cord[] } {
  const props: DecorProp[] = [];
  const cords: Cord[] = [];
  const ceiling = clearHeight(layout.level);
  const low = layout.level === 0 ? 2.6 : PENDANT_LOW;

  for (const p of layout.furniture) {
    for (const [a, b] of PENDANTS[p.type] ?? []) {
      const x = p.x + COS[p.rot] * a + SIN[p.rot] * b;
      const z = p.z - SIN[p.rot] * a + COS[p.rot] * b;
      props.push({ name: "pendant", x, y: low, z, yaw: 0 });
      cords.push({ x, z, y0: low + PENDANT_H, y1: ceiling });
    }
    if (p.type === "meetingTable") {
      // A laptop open at each end of the long sides, facing the chairs on that side.
      for (const [a, side] of [[-0.6, -1], [0.6, 1]] as const) {
        const lx = a;
        const lz = side * 0.28;
        props.push({ name: "laptop", x: p.x + COS[p.rot] * lx + SIN[p.rot] * lz, y: p.height, z: p.z - SIN[p.rot] * lx + COS[p.rot] * lz, yaw: (p.rot * Math.PI) / 2 + (side > 0 ? 0 : Math.PI) });
      }
    }
    if (p.type === "executiveDesk") {
      // On the main run, right of the monitor, open toward the CEO.
      const [lx, lz] = [0.95, 0.5];
      props.push({ name: "laptop", x: p.x + COS[p.rot] * lx + SIN[p.rot] * lz, y: p.height, z: p.z - SIN[p.rot] * lx + COS[p.rot] * lz, yaw: (p.rot * Math.PI) / 2 + Math.PI });
    }
    // The Game Room has its own floor lamps (kit pieces) by its seats.
    if (p.type === "sofa" && layout.level !== AMENITY_LEVEL) {
      // A floor lamp just past one end of every sofa.
      const a = 1.28;
      props.push({ name: "floor_lamp", x: p.x + COS[p.rot] * a, y: 0, z: p.z - SIN[p.rot] * a, yaw: 0 });
    }
    if (p.type === "receptionDesk") {
      // Two vases on the raised marble counter, which runs from z -0.05 to the front edge (+0.45)
      // in the desk's frame. Behind it is a drop to the working top, so keep them on its middle.
      props.push(on(p, "vase_1", -1.2, 0.2, p.height, 0.4));
      props.push(on(p, "vase_2", -0.92, 0.2, p.height, 1.3));
      // A small plant at the other end of the counter.
      props.push(on(p, "plant_pot", 1.18, 0.12, p.height, 0.6));
    }
    if (p.type === "credenza" && layout.level > 0 && !isSpecialLevel(layout.level) && /^c\d\d$/.test(p.cell)) {
      // Under an office floor's space screen: books at one end, a small plant at the other, the
      // middle left clear below the picture.
      props.push(on(p, "books", -0.62, 0, p.height, 0.15));
      props.push(on(p, "plant_pot", 0.66, 0, p.height, 0.9));
    }
    if (p.type === "credenza" && layout.level === 0) {
      // The low credenza behind the receptionist: books, a brass vase and a plant, kept low.
      props.push(on(p, "books", -0.62, 0, p.height, 0.2));
      props.push(on(p, "vase_brass", 0.05, 0.02, p.height));
      props.push(on(p, "plant_pot", 0.66, 0, p.height, 1.1));
    }
  }

  if (layout.level === CEO_LEVEL) ceoDecor(layout, props, cords, ceiling);
  if (layout.level === MEETING_LEVEL) meetingDecor(layout, props);
  if (layout.level === AMENITY_LEVEL) gameRoomDecor(layout, props);
  const { core } = liftFrame(layout.level);
  const sideZ = (core.z0 + core.z1) / 2;
  if (layout.level === 0) {
    // The lobby: art on both side faces of the Core.
    props.push({ name: "art_2", x: core.x1 + WALL_GAP, y: 1.5, z: sideZ, yaw: Math.PI / 2 });
    props.push({ name: "art_2", x: core.x0 - WALL_GAP, y: 1.5, z: sideZ, yaw: -Math.PI / 2 });
  } else if (!isSpecialLevel(layout.level)) {
    // Office floors: art on both side faces of the Core, a clock on the slats of the flank beside
    // the doors (on their faces, not the Core's plaster behind them).
    props.push({ name: "art_1", x: core.x1 + WALL_GAP, y: 0.95, z: sideZ, yaw: Math.PI / 2 });
    props.push({ name: "art_1", x: core.x0 - WALL_GAP, y: 0.95, z: sideZ, yaw: -Math.PI / 2 });
    props.push({ name: "clock", x: -3.25, y: 2.25, z: core.z1 + CORE_CLADDING.depth + WALL_GAP, yaw: 0 });
  }
  hangPhotos(props, layout.level);
  return { props, cords };
}

/** A prop at (a, b) in a piece's own frame (it faces +z), `y` above the floor, turned with it. */
function on(p: FloorLayout["furniture"][number], name: DecorName, a: number, b: number, y: number, yaw = 0): DecorProp {
  return { name, x: p.x + COS[p.rot] * a + SIN[p.rot] * b, y, z: p.z - SIN[p.rot] * a + COS[p.rot] * b, yaw: (p.rot * Math.PI) / 2 + yaw };
}

/**
 * The CEO suite's styling, kept sparse so each piece reads: lamps on the desks and the credenza
 * behind the CEO, one object pair on the other credenza, books
 * and a vase in the bookcases, art on the Core's side faces above the bookcases, a plant or a vase
 * on the side tables, books on the coffee tables, a floor lamp by each sofa, pendants over the bar.
 */
function ceoDecor(layout: FloorLayout, props: DecorProp[], cords: Cord[], ceiling: number): void {
  const shelves = [0.47, 0.92, 1.37];
  let k = 0;
  for (const p of layout.furniture) {
    switch (p.type) {
      case "executiveDesk":
        props.push(on(p, "desk_lamp", -1.2, 0.75, p.height, 0.5));
        props.push(on(p, "books", -0.75, 0.85, p.height, 0.15));
        break;
      case "desk":
        props.push(on(p, "desk_lamp", -0.62, 0.2, p.height, 0.4));
        props.push(on(p, "plant_pot", 0.62, 0.22, p.height));
        break;
      case "credenza":
        if (p.cell === "executive") {
          // Behind the CEO: a lamp at each end, art leaning in the middle, a vase.
          props.push(on(p, "desk_lamp", -0.78, 0.02, p.height, Math.PI));
          props.push(on(p, "desk_lamp", 0.78, 0.02, p.height, Math.PI));
          props.push(on(p, "art_2", 0, -0.2, p.height));
          props.push(on(p, "vase_brass", 0.42, 0.05, p.height));
          break;
        }
        props.push(on(p, "bust", -0.62, 0, p.height, 0.4));
        props.push(on(p, "vase_brass", 0.68, 0, p.height));
        break;
      case "bookcase": {
        // Books in two cubes and a vase in a third, a different pick per bookcase.
        const cols = [-0.4, 0, 0.4];
        props.push(on(p, "books", cols[k % 3], 0.02, shelves[k % 3]));
        props.push(on(p, "books", cols[(k + 1) % 3], 0.02, shelves[(k + 2) % 3]));
        props.push(on(p, "vase_1", cols[(k + 2) % 3], 0.02, shelves[(k + 1) % 3]));
        k += 1;
        break;
      }
      case "sideTable":
        props.push(on(p, p.cell === "lounge" ? "plant_pot" : "vase_2", 0, 0, p.height));
        break;
      case "coffeeTable":
        props.push(on(p, "books", 0, 0, p.height, 0.3));
        break;
      case "leatherSofa":
        props.push(on(p, "floor_lamp", 1.32, 0.1, 0));
        break;
      case "kitchenCounter":
        if (p.cell !== "bar") break;
        props.push(on(p, "vase_brass", -0.8, 0, p.height));
        props.push(on(p, "plant_pot", 0.85, 0, p.height));
        for (const a of [-0.7, 0.7]) {
          const lamp = on(p, "pendant", a, 0, PENDANT_LOW);
          props.push(lamp);
          cords.push({ x: lamp.x, z: lamp.z, y0: PENDANT_LOW + PENDANT_H, y1: ceiling });
        }
        break;
    }
  }
  // Art on the Core's side faces, above the bookcases.
  const { core } = liftFrame(layout.level);
  const z = core.z0 + 1.85;
  props.push({ name: "art_2", x: core.x1 + WALL_GAP, y: 1.95, z, yaw: Math.PI / 2 });
  props.push({ name: "art_2", x: core.x0 - WALL_GAP, y: 1.95, z, yaw: -Math.PI / 2 });
}

/**
 * The Meeting floor's styling: the coffee set and a plant on the coffee point's credenza with art
 * on the white wall above it, low objects on the other credenzas (under S4 they stay below the
 * screen), books on the coffee tables, a plant or a vase on the side tables, a floor lamp by the
 * lounge sofa, and art on the outer faces of the side screens' white panels and on the Core.
 */
function meetingDecor(layout: FloorLayout, props: DecorProp[]): void {
  for (const p of layout.furniture) {
    switch (p.type) {
      case "credenza":
        if (p.cell === "coffee") {
          props.push(on(p, "coffee_set", 0.42, 0, p.height));
          props.push(on(p, "plant_pot", -0.72, 0, p.height, 0.6));
        } else if (p.cell === "hall") {
          props.push(on(p, "books", -0.62, 0, p.height, 0.15));
          props.push(on(p, "vase_brass", 0.64, 0, p.height));
        } else if (p.cell === "foyer") {
          props.push(on(p, "vase_1", -0.66, 0, p.height, 0.4));
          props.push(on(p, "books", 0.6, 0, p.height, 0.2));
        } else {
          props.push(on(p, "plant_pot", 0, 0, p.height, 0.3));
        }
        break;
      case "sideTable":
        props.push(on(p, p.cell === "foyer" ? "plant_pot" : "vase_2", 0, 0, p.height));
        break;
      case "coffeeTable":
        props.push(on(p, "books", 0, 0, p.height, 0.3));
        break;
      case "leatherSofa":
        props.push(on(p, "floor_lamp", 1.32, 0.1, 0));
        break;
    }
  }
  const face = HALL_SIDE_X - FEATURE_T / 2;
  const out = HALL_SIDE_X + FEATURE_T / 2;
  // Over the coffee point, on the white wall at the hall's front corner.
  props.push({ name: "art_1", x: -face + WALL_GAP, y: 1.15, z: 14.0, yaw: Math.PI / 2 });
  // The outer faces of the side screens' white panels: toward the huddle corner and the lounge.
  props.push({ name: "art_1", x: out + WALL_GAP, y: 0.95, z: TABLE.z, yaw: Math.PI / 2 });
  props.push({ name: "art_1", x: -out - WALL_GAP, y: 0.95, z: TABLE.z, yaw: -Math.PI / 2 });
  // Art on both side faces of the Core, as on the office floors.
  const { core } = liftFrame(layout.level);
  const sideZ = (core.z0 + core.z1) / 2;
  props.push({ name: "art_2", x: core.x1 + WALL_GAP, y: 1.5, z: sideZ, yaw: Math.PI / 2 });
  props.push({ name: "art_2", x: core.x0 - WALL_GAP, y: 1.5, z: sideZ, yaw: -Math.PI / 2 });
}

/**
 * The Game Room's styling, kept low and clear of the games: a plant or a vase on the side tables,
 * books on the drawing corner's coffee table, objects on the darts room's credenza, and art on
 * both side faces of the Core. Nothing on the chess tables, the high tables or the lane.
 */
function gameRoomDecor(layout: FloorLayout, props: DecorProp[]): void {
  for (const p of layout.furniture) {
    switch (p.type) {
      case "sideTable":
        props.push(on(p, p.cell === "chess" ? "vase_2" : "plant_pot", 0, 0, p.height));
        break;
      case "coffeeTable":
        props.push(on(p, "books", 0, 0, p.height, 0.3));
        break;
      case "credenza":
        props.push(on(p, "books", -0.62, 0, p.height, 0.15));
        props.push(on(p, "plant_pot", 0.66, 0, p.height, 0.9));
        break;
    }
  }
  const { core } = liftFrame(layout.level);
  const sideZ = (core.z0 + core.z1) / 2;
  props.push({ name: "art_2", x: core.x1 + WALL_GAP, y: 1.5, z: sideZ, yaw: Math.PI / 2 });
  props.push({ name: "art_2", x: core.x0 - WALL_GAP, y: 1.5, z: sideZ, yaw: -Math.PI / 2 });
}
