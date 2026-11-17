import { describe, expect, it } from "vitest";
import { layoutFor } from "../../interior/layouts";
import { isWalkableIn } from "../../interior/interiorWalkable";
import { clearLine, landNear, LANDING, type LandingWorld, type Pose, yawToward } from "../landingSpot";

const open: LandingWorld = { free: () => true };
const agentAt = (x: number, z: number, yaw = 0): Pose => ({ x, z, yaw });

/** How far the player's facing is from pointing straight at the agent, radians. */
function facingError(spot: Pose, agent: Pose): number {
  const want = Math.atan2(agent.x - spot.x, agent.z - spot.z);
  return Math.abs(Math.atan2(Math.sin(spot.yaw - want), Math.cos(spot.yaw - want)));
}

describe("landing next to an agent", () => {
  it("lands a step in front of the agent, facing it, on open floor", () => {
    // The agent faces +z.
    const spot = landNear(agentAt(2, 3, 0), open)!;
    expect(spot.x).toBeCloseTo(2, 6);
    expect(spot.z).toBeCloseTo(3 + LANDING.rings[0], 6);
    // Facing back toward the agent: -z.
    expect(Math.abs(spot.yaw)).toBeCloseTo(Math.PI, 6);
    expect(facingError(spot, agentAt(2, 3))).toBeLessThan(1e-6);
  });

  it("follows the way the agent faces", () => {
    // Facing +x.
    const spot = landNear(agentAt(0, 0, Math.PI / 2), open)!;
    expect(spot.x).toBeCloseTo(LANDING.rings[0], 6);
    expect(spot.z).toBeCloseTo(0, 6);
    expect(spot.yaw).toBeCloseTo(-Math.PI / 2, 6);
  });

  it("yawToward points forward (sin yaw, cos yaw) at the target", () => {
    expect(yawToward(0, 0, 0, 5)).toBeCloseTo(0, 9);
    expect(yawToward(0, 0, 5, 0)).toBeCloseTo(Math.PI / 2, 9);
    expect(yawToward(0, 0, -5, 0)).toBeCloseTo(-Math.PI / 2, 9);
  });

  it("steps around a desk in front of the agent", () => {
    // A seated agent faces its desk: everything with z > 0.4 in front of it is furniture.
    const world: LandingWorld = { free: (_x, z) => z < 0.4 };
    const agent = agentAt(0, 0, 0);
    const spot = landNear(agent, world)!;
    expect(world.free(spot.x, spot.z)).toBe(true);
    expect(Math.hypot(spot.x, spot.z)).toBeCloseTo(LANDING.rings[0], 6);
    expect(facingError(spot, agent)).toBeLessThan(1e-6);
    // The first free spot beside the desk, not the one straight behind.
    expect(Math.abs(spot.x)).toBeGreaterThan(0.5);
  });

  it("never lands on the far side of a wall, even where the floor is free", () => {
    // A wall across x = 0.5..0.8; the agent stands left of it facing the wall.
    const wall = (x: number) => x > 0.5 && x < 0.8;
    const world: LandingWorld = { free: (x) => !wall(x) };
    const agent = agentAt(0, 0, Math.PI / 2);
    const spot = landNear(agent, world)!;
    expect(spot.x).toBeLessThan(0.5);
    expect(clearLine(world, spot, agent)).toBe(true);
    // The spot straight ahead is free floor, but the wall is between it and the agent.
    expect(world.free(LANDING.rings[0], 0)).toBe(true);
    expect(clearLine(world, { x: LANDING.rings[0], z: 0 }, agent)).toBe(false);
  });

  it("uses the thin test for the line and the body test for the spot", () => {
    // The body needs room (nothing within x 0.3..1.1); the line only minds the wall itself.
    const world: LandingWorld = { free: (x) => x < 0.3 || x > 1.1, open: (x) => !(x > 0.6 && x < 0.8) };
    const spot = landNear(agentAt(0, 0, Math.PI / 2), world)!;
    expect(world.free(spot.x, spot.z)).toBe(true);
    expect(spot.x).toBeLessThan(0.3);
  });

  it("tries a wider ring when the first is full", () => {
    // Nothing free within 1.5 m of the agent.
    const world: LandingWorld = { free: (x, z) => Math.hypot(x, z) > 1.5, open: () => true };
    const spot = landNear(agentAt(0, 0, 0), world)!;
    expect(Math.hypot(spot.x, spot.z)).toBeCloseTo(LANDING.rings[1], 6);
    expect(facingError(spot, agentAt(0, 0))).toBeLessThan(1e-6);
  });

  it("falls back to the desk's approach spot, facing the agent", () => {
    // Only a small pocket at the approach point is free.
    const world: LandingWorld = { free: (x, z) => Math.hypot(x - 0.4, z + 0.8) < 0.05, open: () => true };
    const agent = agentAt(0, 0, 0);
    const spot = landNear(agent, world, { fallback: { x: 0.4, z: -0.8 } })!;
    expect(spot.x).toBe(0.4);
    expect(spot.z).toBe(-0.8);
    expect(facingError(spot, agent)).toBeLessThan(1e-6);
  });

  it("gives up when nothing is free, fallback included", () => {
    const blocked: LandingWorld = { free: () => false };
    expect(landNear(agentAt(0, 0), blocked)).toBeNull();
    expect(landNear(agentAt(0, 0), blocked, { fallback: { x: 1, z: 1 } })).toBeNull();
    expect(landNear(agentAt(0, 0), blocked, { fallback: null })).toBeNull();
  });

  it("finds a free spot facing every desk of real office floors", () => {
    for (const [level, seed] of [
      [1, 1000],
      [2, 1000],
      [3, 1000],
      [7, 1234],
    ] as const) {
      const layout = layoutFor(level, seed);
      const world: LandingWorld = {
        free: (x, z) => isWalkableIn(layout, x, z),
        open: (x, z) => isWalkableIn(layout, x, z, 0.05),
      };
      expect(layout.desks.length).toBeGreaterThan(0);
      for (const desk of layout.desks) {
        // Seated at the desk, and standing at its approach point with the back to the desk.
        const poses: Pose[] = [
          { x: desk.seat[0], z: desk.seat[1], yaw: desk.facing },
          { x: desk.approach[0], z: desk.approach[1], yaw: desk.facing + Math.PI },
        ];
        for (const agent of poses) {
          const spot = landNear(agent, world, { fallback: { x: desk.approach[0], z: desk.approach[1] } });
          expect(spot, `level ${level} desk ${desk.id}`).not.toBeNull();
          expect(isWalkableIn(layout, spot!.x, spot!.z)).toBe(true);
          expect(facingError(spot!, agent)).toBeLessThan(1e-6);
          expect(Math.hypot(spot!.x - agent.x, spot!.z - agent.z)).toBeLessThanOrEqual(LANDING.rings[LANDING.rings.length - 1] + 1e-6);
        }
      }
    }
  });
});
