// The island as the scooter sees it: the walker's ground, water line and obstacles, plus how fast
// each surface rolls and the other people, who the scooter stops against.
import { outdoorObstacles } from "../outdoorObstacles";
import type { Obstacle } from "../slide";
import { onLand, surfaceHeight, surfaceKind } from "../walkable";
import { raycastBuildings } from "../../world/colliders";
import type { RideWorld } from "./ridePhysics";

/** Other bodies the scooter must not ride through (other people, by id), kept by whoever draws them. */
export const rideBodies = new Map<string, { x: number; z: number }>();
/** How wide a standing person is to the scooter. */
const PERSON_RADIUS = 0.3;

export const islandRideWorld: RideWorld = {
  ground: surfaceHeight,
  land: onLand,
  surface: surfaceKind,
  obstacles(x, y, z, range) {
    const out: Obstacle[] = outdoorObstacles(x, y, z, range, raycastBuildings);
    for (const b of rideBodies.values()) {
      if (Math.hypot(b.x - x, b.z - z) < range + PERSON_RADIUS) out.push({ kind: "circle", x: b.x, z: b.z, r: PERSON_RADIUS });
    }
    return out;
  },
};
