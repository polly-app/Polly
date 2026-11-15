import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BODY_RADIUS } from "../dimensions";
import { distanceToBlocker, boundsOf } from "../footprint";
import { insideOctagon } from "../geom";
import { layoutFor } from "../layouts";
import { centreOf, liftFrame } from "../liftFrame";
import { plateFor } from "../specialFloors";
import type { FloorLayout } from "../types";

// Feature: office-performance-and-feel, Property 17: Seats and Lift_Lobby stay reachable.

const STEP = 0.1;

/** A 0.1 m raster of the floor with every obstacle inflated by the body radius, flood-filled from the lift door. */
function reachFrom(layout: FloorLayout, from: [number, number]): (x: number, z: number) => boolean {
  const plate = plateFor(layout.level);
  const o = -(plate.half + 0.5);
  const n = Math.ceil((2 * -o) / STEP) + 1;
  const free = new Uint8Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = o + i * STEP;
      const z = o + j * STEP;
      const ext = layout.walkable.extensions.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
      free[i * n + j] = insideOctagon(x, z, BODY_RADIUS, plate) || ext ? 1 : 0;
    }
  for (const b of layout.walkable.blockers) {
    const r = boundsOf(b);
    for (let i = Math.max(0, Math.floor((r.x0 - BODY_RADIUS - o) / STEP)); i <= Math.min(n - 1, Math.ceil((r.x1 + BODY_RADIUS - o) / STEP)); i++)
      for (let j = Math.max(0, Math.floor((r.z0 - BODY_RADIUS - o) / STEP)); j <= Math.min(n - 1, Math.ceil((r.z1 + BODY_RADIUS - o) / STEP)); j++)
        if (distanceToBlocker(b, o + i * STEP, o + j * STEP) < BODY_RADIUS) free[i * n + j] = 0;
  }
  const seen = new Uint8Array(n * n);
  const s = Math.round((from[0] - o) / STEP) * n + Math.round((from[1] - o) / STEP);
  const stack = free[s] ? [s] : [];
  if (free[s]) seen[s] = 1;
  while (stack.length) {
    const k = stack.pop()!;
    const i = Math.floor(k / n);
    const j = k % n;
    for (const [a, c] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (a < 0 || c < 0 || a >= n || c >= n) continue;
      const m = a * n + c;
      if (free[m] && !seen[m]) {
        seen[m] = 1;
        stack.push(m);
      }
    }
  }
  return (x, z) => {
    const i = Math.round((x - o) / STEP);
    const j = Math.round((z - o) / STEP);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) if (seen[(i + di) * n + (j + dj)]) return true;
    return false;
  };
}

describe("reachability with the round body and visual footprints", () => {
  it("reaches every desk, every seat and the Lift_Lobby from the lift door, on every floor and seed", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 27 }), fc.integer({ min: 0, max: 9999 }), (level, seed) => {
        const layout = layoutFor(level, seed);
        const f = liftFrame(level);
        // The lift door: just in front of the doors, in the recess.
        const reach = reachFrom(layout, [0, f.cabinFrontZ + 0.4]);
        expect(reach(...centreOf(f.liftLobby))).toBe(true);
        expect(reach(...f.rideStand)).toBe(true);
        for (const d of layout.desks) expect(reach(...d.approach)).toBe(true);
        for (const s of layout.spots ?? []) expect(reach(...s.approach)).toBe(true);
        for (const z of layout.zones) if (z.approach) expect(reach(...z.approach)).toBe(true);
      }),
      { numRuns: 30 },
    );
  });
});
