// Feature: hq-interior-lobby-lift-floors, Property 10: The player never leaves the walkable area
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { floorY } from "../../interior/dimensions";
import { HQ, localToWorld, worldToLocal } from "../../interior/hqFrame";
import { interiorSession } from "../../interior/interiorStore";
import { isInteriorWalkable } from "../../interior/interiorWalkable";
import { interiorWorld } from "../../interior/interiorWorld";
import { interiorSlideWorld } from "../interiorObstacles";
import { WALK_SPEED } from "../constants";
import { createPlayer, stepPlayer, type World } from "../movement";

type Step = { forward: number; right: number; run: boolean; jump: boolean; yaw: number; dt: number };

const step = fc.record({
  forward: fc.constantFrom(-1, 0, 1),
  right: fc.constantFrom(-1, 0, 1),
  run: fc.boolean(),
  jump: fc.boolean(),
  yaw: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  dt: fc.double({ min: 1 / 240, max: 0.1, noNaN: true }),
});

/** Walks from just inside the entrance and checks every position and every grounded height. */
function walk(steps: Step[], seed: number, world: World) {
  interiorSession.active = true;
  interiorSession.level = 0;
  interiorSession.seed = seed;
  const [wx, wz] = localToWorld(0, 18.5);
  const player = createPlayer(wx, wz, HQ.ry + Math.PI, world);
  const floor = floorY(0, HQ.baseY);
  for (const st of steps) {
    stepPlayer(player, { forward: st.forward, right: st.right, run: st.run, jump: st.jump }, st.dt, st.yaw, world);
    const [lx, lz] = worldToLocal(player.x, player.z);
    if (!isInteriorWalkable(lx, lz, 0, seed, 0)) return `left the walkable area at (${lx}, ${lz})`;
    if (player.grounded && Math.abs(player.y - floor) > 0.01) return `grounded at height ${player.y}, floor ${floor}`;
  }
  return null;
}

describe.each([
  ["the walkability grid (interiorWorld)", interiorWorld],
  ["the slide obstacles (interiorSlideWorld)", interiorSlideWorld],
] as const)("Property 10: walking in the lobby with %s", (_name, world) => {
  it("never leaves the walkable area, and grounded feet stay on the lobby floor", () => {
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 300 }), fc.integer({ min: 0, max: 9999 }), (steps, seed) => {
        expect(walk(steps, seed, world)).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it("holds over one long walk of 10,000 steps", () => {
    const [steps] = fc.sample(fc.array(step, { minLength: 10000, maxLength: 10000 }), { numRuns: 1, seed: 7 });
    expect(walk(steps, 1000, world)).toBeNull();
  });

  it("walks from the corridor to the lift alcove with the keys held down", () => {
    interiorSession.active = true;
    interiorSession.level = 0;
    const [wx, wz] = localToWorld(0, 18.5);
    const player = createPlayer(wx, wz, HQ.ry + Math.PI, world);
    // Facing -z in HQ-local space is world yaw HQ.ry + PI.
    // About 14.4 m at walking pace (ten seconds of the old 1.45 m/s walk).
    const frames = Math.round((14.4 / WALK_SPEED) * 60);
    for (let i = 0; i < frames; i++) stepPlayer(player, { forward: 1, right: 0, run: false, jump: false }, 1 / 60, HQ.ry + Math.PI, world);
    const [lx, lz] = worldToLocal(player.x, player.z);
    expect(Math.abs(lx)).toBeLessThan(0.5);
    expect(lz).toBeLessThan(4.5);
    expect(lz).toBeGreaterThan(2.0);
  });
});
