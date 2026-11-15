// The hand-authored lobby (level 0): reception, two sofas, four plants, the Core with the lift,
// a partition closing the three back cells, and the entrance corridor out through the porch.
// Pure and deterministic: no seed.

import { ENTRANCE, ENTRANCE_CORRIDOR, LIFT_LOBBY } from "./dimensions";
import { furnitureBlockers, type Rot, place } from "./furniture";
import { CELL_IDS, CELL_RECTS, clearHeight, coreBlockers } from "./shell";
import type { Blocker, FloorLayout, Placement, Rect } from "./types";

/** Thickness of the jamb blockers on the facade and porch lines. */
const THIN = 0.2;

const wall = (rect: Rect): Blocker => ({ rect, height: clearHeight(0), kind: "wall" });

/** Placements of the lobby, in the order they are generated. */
function lobbyFurniture(): Placement[] {
  const sofa = (x: number, z: number, rot: Rot) => place("sofa", x, z, rot);
  return [
    place("receptionDesk", -9.2, 11.0, 0),
    sofa(9.0, 13.0, 0),
    sofa(13.0, 9.0, 1),
    place("plant", -6.2, 6.2, 0),
    place("plant", 6.2, 6.2, 0),
    place("plant", -12.5, 12.5, 0),
    place("plant", 12.5, 12.5, 0),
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
