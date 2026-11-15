// Where the decorative props of a floor go: pendant lamps over the tables and the reception,
// framed art and a clock on the walls of the Core, vases on the reception counter. Pure: no React,
// Three.js or DOM imports. Props block nobody (they hang above heads or sit on walls and tops).
//
// Coordinates are HQ-local; `y` is the height above the floor of the level of the prop's bottom.

import { CORE } from "./dimensions";
import type { DecorName } from "./modelKit";
import { clearHeight } from "./shell";
import { isSpecialLevel } from "./specialFloors";
import type { FloorLayout, FurnitureType } from "./types";

export type DecorProp = { name: DecorName; x: number; y: number; z: number; yaw: number };
/** A pendant's cord: from the top of its lamp up to the ceiling. */
export type Cord = { x: number; z: number; y0: number; y1: number };

/** Height of the bottom of a pendant's globe above the floor, and the lamp's height. */
export const PENDANT_LOW = 1.95;
export const PENDANT_H = 0.62;

/** Pendants over each kind of table, at (x, z) in its own frame, metres from its centre. */
const PENDANTS: Partial<Record<FurnitureType, [number, number][]>> = {
  meetingTable: [[-0.6, 0], [0.6, 0]],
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
    if (p.type === "sofa") {
      // A floor lamp just past one end of every sofa.
      const a = 1.28;
      props.push({ name: "floor_lamp", x: p.x + COS[p.rot] * a, y: 0, z: p.z - SIN[p.rot] * a, yaw: 0 });
    }
    if (p.type === "receptionDesk") {
      const vx = p.x + COS[p.rot] * -1.15;
      const vz = p.z - SIN[p.rot] * -1.15;
      props.push({ name: "vase_1", x: vx, y: p.height, z: vz, yaw: 0.4 });
      props.push({ name: "vase_2", x: vx + 0.28, y: p.height, z: vz - 0.12, yaw: 1.3 });
    }
  }

  const off = 0.02;
  if (layout.level === 0) {
    // The lobby: art above the bookshelves either side of the Core, a clock beside the lift.
    props.push({ name: "art_2", x: -9, y: 2.35, z: CORE.z0 + off, yaw: 0 });
    props.push({ name: "art_2", x: 9, y: 2.35, z: CORE.z0 + off, yaw: 0 });
    props.push({ name: "clock", x: -3.5, y: 2.75, z: CORE.z1 + off, yaw: 0 });
  } else if (!isSpecialLevel(layout.level)) {
    // Office floors: art on the three plain faces of the Core, a clock beside the lift doors.
    props.push({ name: "art_1", x: CORE.x1 + off, y: 0.95, z: 0, yaw: Math.PI / 2 });
    props.push({ name: "art_1", x: CORE.x0 - off, y: 0.95, z: 0, yaw: -Math.PI / 2 });
    props.push({ name: "art_2", x: 0, y: 1.1, z: CORE.z0 - off, yaw: Math.PI });
    props.push({ name: "clock", x: -3.5, y: 2.2, z: CORE.z1 + off, yaw: 0 });
  }
  return { props, cords };
}
