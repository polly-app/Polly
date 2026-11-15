// The hand-authored lobby (level 0). Walking in from the plaza: a welcome rug with the floor
// directory beside it, the lift straight ahead under the lit Polly wordmark with a tall plant on
// each side, the walnut reception on the left with its receptionist, a waiting lounge on the
// right, and a reading corner in front of a wall of bookshelves on each side of the Core. A
// partition closes the three back cells. Pure and deterministic: no seed.

import { ENTRANCE, ENTRANCE_CORRIDOR, LIFT_LOBBY } from "./dimensions";
import { furnitureBlockers, type Rot, place } from "./furniture";
import { CELL_IDS, CELL_RECTS, clearHeight, coreBlockers } from "./shell";
import type { Blocker, FloorLayout, Placement, Rect } from "./types";

/** Thickness of the jamb blockers on the facade and porch lines. */
const THIN = 0.2;

const wall = (rect: Rect): Blocker => ({ rect, height: clearHeight(0), kind: "wall" });

/** Where the receptionist stands, behind the reception desk, facing the entrance. */
export const RECEPTIONIST: { x: number; z: number; yaw: number } = { x: -9, z: 9.45, yaw: 0 };

/** Placements of the lobby, in the order they are generated. */
function lobbyFurniture(): Placement[] {
  const p = (type: Placement["type"], x: number, z: number, rot: Rot = 0) => place(type, x, z, rot);
  return [
    // Arrival: a rug inside the doors, planters along the glass, plants either side of the lift.
    p("rug", 0, 13.2),
    p("planter", -6.5, 15.9),
    p("planter", 6.5, 15.9),
    p("tallPlant", -3.45, 5.45),
    p("tallPlant", 3.45, 5.45),
    p("kiosk", 3.4, 12.6),
    // Reception, on the left.
    p("receptionDesk", -9, 10.5),
    p("tallPlant", -11.4, 10.6),
    p("plant", -6.4, 10.5),
    // Waiting lounge, on the right.
    p("rugAlt", 9.4, 10.6),
    p("sofa", 9.4, 12.15, 2),
    p("armchair", 7.45, 10.4, 1),
    p("armchair", 11.35, 10.4, 3),
    p("coffeeTable", 9.4, 10.5),
    p("tallPlant", 13.6, 7.2),
    // Reading corners in front of the bookshelves on the partition, either side of the Core.
    p("shelf", -7, -4.29),
    p("shelf", -9, -4.29),
    p("shelf", -11, -4.29),
    p("shelf", 7, -4.29),
    p("shelf", 9, -4.29),
    p("shelf", 11, -4.29),
    p("rug", -10, -0.4, 1),
    p("sofa", -10, -2.45),
    p("armchair", -12.2, 0.2, 1),
    p("armchair", -7.8, 0.2, 3),
    p("coffeeTable", -10, -0.6),
    p("armchair", 8.6, 0.6, 1),
    p("armchair", 11.4, 0.6, 3),
    p("coffeeTable", 10, 0.6, 1),
    p("tallPlant", 14.4, -2.6),
    p("tallPlant", -14.4, 4.2),
  ];
}

/** Jamb blockers: the facade and porch-front lines are solid except for the 4 m doorway. */
function entranceJambs(): Blocker[] {
  const out: Blocker[] = [];
  for (const z of [ENTRANCE.facadeZ, ENTRANCE.porchFrontZ]) {
    for (const s of [-1, 1]) {
      const a = s * ENTRANCE.halfWidth;
      const b = s * ENTRANCE.porchHalf;
      out.push(wall({ x0: Math.min(a, b), z0: z - THIN / 2, x1: Math.max(a, b), z1: z + THIN / 2 }));
    }
  }
  // The glass sides of the porch, between the facade and its front. They matter to the camera
  // only: the corridor is narrower than the porch, so nobody can walk into them.
  for (const s of [-1, 1]) {
    const x = s * ENTRANCE.porchHalf;
    out.push({
      rect: { x0: x - THIN / 2, z0: ENTRANCE.facadeZ, x1: x + THIN / 2, z1: ENTRANCE.porchFrontZ },
      height: ENTRANCE.height,
      kind: "wall",
    });
  }
  return out;
}

export function lobbyLayout(): FloorLayout {
  const furniture = lobbyFurniture();
  // A partition runs wall to wall along z = -4.5 and closes the three back cells. As collision
  // data it fills the whole back row, so no walkable point lies behind it that nobody can reach.
  const first = CELL_RECTS.c00;
  const last = CELL_RECTS.c20;
  const partition = wall({ x0: first.x0, z0: first.z0, x1: last.x1, z1: first.z1 });
  return {
    level: 0,
    seed: 0,
    zones: CELL_IDS.map((cell) => ({ cell, type: "open" as const, rect: CELL_RECTS[cell] })),
    furniture,
    desks: [],
    walkable: {
      blockers: [...coreBlockers(clearHeight(0)), partition, ...entranceJambs(), ...furnitureBlockers(furniture)],
      extensions: [ENTRANCE_CORRIDOR],
    },
    liftLobby: { ...LIFT_LOBBY },
  };
}
