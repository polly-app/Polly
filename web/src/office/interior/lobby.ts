// The hand-authored lobby (level 0). Walking in from the plaza, the lift is straight ahead at the
// far end of a clear walkway, set in the Core on the back face under the lit Polly wordmark.
// The plan is symmetric about the walkway: a welcome rug with the floor directory beside it; the
// walnut reception on the left, open to the glass behind it but for a low credenza, and on the
// right the waiting lounge facing a slate blue media wall with a display; planters lining the
// walkway; a reading lounge in front of open bookshelves on the left and a coffee point in front
// of the same shelves on the right; and two window lounges looking out of the back glass either
// side of the Core. Pure and deterministic: no seed.

import { ENTRANCE, ENTRANCE_CORRIDOR } from "./dimensions";
import { displayOn, featureBlockers, featureWall } from "./featureWalls";
import { furnitureBlockers, type Rot, place } from "./furniture";
import { liftFrame } from "./liftFrame";
import { CELL_IDS, CELL_RECTS, clearHeight, columnBlockers, coreBlockers } from "./shell";
import { plateFor } from "./specialFloors";
import type { Blocker, Feature, FloorLayout, Placement, Rect } from "./types";

/** Thickness of the jamb blockers on the facade and porch lines. */
const THIN = 0.2;

const wall = (rect: Rect): Blocker => ({ rect, height: clearHeight(0), kind: "wall" });

/** The reception desk's centre; it faces the entrance (+z). */
export const RECEPTION_DESK = { x: -9, z: 10.5 } as const;

/** Where the receptionist stands, behind the reception desk at its monitor, facing the entrance. */
export const RECEPTIONIST: { x: number; z: number; yaw: number } = { x: RECEPTION_DESK.x, z: RECEPTION_DESK.z - 0.85, yaw: 0 };

/** The media wall behind the waiting lounge: its line, its reach and height. */
const MEDIA_WALL = { z: 8.5, x0: 5.8, x1: 12.2, height: 3.2 } as const;

/** The walkway from the doorway to the lift, kept clear of furniture. */
export const LOBBY_WALKWAY: Rect = { x0: -2.4, z0: liftFrame(0).liftLobby.z1, x1: 2.4, z1: 16.9 };

/** Placements of the lobby, in the order they are generated. */
function lobbyFurniture(): Placement[] {
  const p = (type: Placement["type"], x: number, z: number, rot: Rot = 0, yaw?: number) => place(type, x, z, rot, undefined, yaw);
  const out: Placement[] = [
    // Arrival: a rug inside the doors, planters along the glass, the directory by the walkway.
    p("rug", 0, 13.2),
    p("planter", -6.5, 15.9),
    p("planter", 6.5, 15.9),
    p("kiosk", 3.4, 12.6),
    // Reception, on the left: the desk with the receptionist's monitor on its working top (facing
    // her, behind the counter), and a low credenza behind her that keeps the view out open.
    p("receptionDesk", RECEPTION_DESK.x, RECEPTION_DESK.z),
    p("monitor", RECEPTION_DESK.x, RECEPTION_DESK.z - 0.17, 2),
    p("credenza", RECEPTION_DESK.x, RECEPTION_DESK.z - 1.95),
    // Waiting lounge, on the right, facing the media wall.
    p("rugAlt", 9, 10.6),
    p("sofa", 9, 12.15, 2),
    p("armchair", 7.05, 10.4, 1),
    p("armchair", 10.95, 10.4, 3),
    p("coffeeTable", 9, 10.5),
    // Planters line the walkway to the lift.
    p("planter", -3.2, 5.6, 1),
    p("planter", 3.2, 5.6, 1),
    p("planter", -3.2, -2.0, 1),
    p("planter", 3.2, -2.0, 1),
    // Reading lounge on the left, in front of open bookshelves.
    p("shelf", -7.2, -4.4),
    p("shelf", -9.1, -4.4),
    p("shelf", -11.0, -4.4),
    p("rug", -9.1, -1.2, 0),
    p("sofa", -9.1, -3.1),
    p("armchair", -11.3, -0.9, 1),
    p("armchair", -6.9, -0.9, 3),
    p("coffeeTable", -9.1, -1.2),
    // Coffee point on the right, the mirror of the reading lounge: a counter centred on the same
    // shelves, three stools, two tables.
    p("shelf", 7.2, -4.4),
    p("shelf", 9.1, -4.4),
    p("shelf", 11.0, -4.4),
    p("kitchenCounter", 9.1, -3.75),
    p("stool", 8.3, -2.95, 2),
    p("stool", 9.1, -2.95, 2),
    p("stool", 9.9, -2.95, 2),
    p("diningTable", 7.55, 0.4),
    p("diningTable", 10.65, 0.4),
    // A tall plant at the outer end of each lounge.
    p("tallPlant", -13.0, -2.6),
    p("tallPlant", 13.0, -2.6),
  ];
  for (const x of [7.55, 10.65])
    for (const dx of [-0.42, 0.42]) {
      out.push(p("chair", x + dx, -0.4, 0));
      out.push(p("chair", x + dx, 1.2, 2));
    }
  // Window lounges either side of the Core, looking out of the back glass.
  for (const s of [-1, 1]) {
    out.push(p("rugAlt", s * 10.6, -12.2, 0));
    out.push(p("sofa", s * 10.6, -10.9, 2));
    out.push(p("coffeeTable", s * 10.6, -12.4));
    out.push(p("armchair", s * 12.5, -12.6, s < 0 ? 1 : 3));
    out.push(p("armchair", s * 8.7, -12.6, s < 0 ? 3 : 1));
    out.push(p("tallPlant", s * 5.2, -11.6));
  }
  return out;
}

/** The lobby's feature wall: the slate blue media wall behind the waiting lounge, its display facing the sofa. */
function lobbyFeatures(): Feature[] {
  const { z, x0, x1, height } = MEDIA_WALL;
  return [featureWall(x0, z, x1, z, height, "accentLobby"), displayOn(9, z, 0, 1)];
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
  const features = lobbyFeatures();
  const lift = liftFrame(0);
  return {
    level: 0,
    seed: 0,
    zones: CELL_IDS.map((cell) => ({ cell, type: "open" as const, rect: CELL_RECTS[cell] })),
    furniture,
    desks: [],
    walkable: {
      blockers: [...coreBlockers(lift, clearHeight(0)), ...columnBlockers(plateFor(0), clearHeight(0)), ...entranceJambs(), ...featureBlockers(features), ...furnitureBlockers(furniture)],
      extensions: [ENTRANCE_CORRIDOR],
    },
    liftLobby: { ...lift.liftLobby },
    features,
  };
}
