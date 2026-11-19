// Where the title screen's film walks the player inside the HQ, in HQ-local metres (+z toward the
// front doors). Pure data, checked against each floor's walkable map in the tests, so a route
// never passes through furniture.

import { liftFrame } from "../interior/liftFrame";
import { CEO_LEVEL } from "../interior/specialFloors";

export type Point = { x: number; z: number };

/** The lobby: in through the front doors, a few steps in (facing -z). */
export const LOBBY_ROUTE: readonly Point[] = [
  { x: 0, z: 16.3 },
  { x: 0.3, z: 10.9 },
];

/**
 * The top floor: out of the lift lobby and round the east side of the sitting group (coffee table
 * and armchairs at z 1.4), to the front of the CEO's desk.
 */
export function ceoRoute(): Point[] {
  const lift = liftFrame(CEO_LEVEL).liftLobby.z1 - 0.5;
  return [
    { x: 0, z: lift },
    { x: 0, z: -0.9 },
    { x: 2.35, z: 0.3 },
    { x: 2.35, z: 3.1 },
    { x: 1.65, z: 4.25 },
  ];
}

/** The executive chair (interior/specialLayout.ts): the CEO faces -z, the window behind. */
export const CEO_CHAIR = { x: 0, z: 7.11, yaw: Math.PI } as const;

/** Walking pace for the film, metres a second: an unhurried walk. */
export const FILM_PACE = 1.3;

/** Seconds a route takes at the film's pace. */
export function routeTime(route: readonly Point[]): number {
  let d = 0;
  for (let i = 1; i < route.length; i++) d += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
  return d / FILM_PACE;
}
