import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mulberry32 } from "../../world/noise";
import { AgentBrain, createClaims } from "../agentBehavior";
import { layoutFloor } from "../layout";
import { centreOf, liftFrame } from "../liftFrame";
import { clearLine, findPath, NAV_MARGIN } from "../nav";
import { isWalkableIn } from "../interiorWalkable";
import type { Point } from "../nav";

/** The centre of the Lift_Lobby of the office floors. */
const ALCOVE: Point = centreOf(liftFrame(1).liftLobby);

describe("findPath", () => {
  it("connects the lift to every desk and every spot with clear straight legs", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9999 }), fc.integer({ min: 1, max: 25 }), (seed, level) => {
        const layout = layoutFloor(seed, level);
        const targets: Point[] = [...layout.desks.map((d) => d.approach), ...(layout.spots ?? []).map((s) => s.approach)];
        for (const t of targets) {
          const path = findPath(layout, ALCOVE, t);
          expect(path).not.toBeNull();
          expect(path![0]).toEqual(ALCOVE);
          expect(path![path!.length - 1]).toEqual(t);
          // Interior legs are clear; the first and last may start or end just inside a margin.
          for (let i = 1; i < path!.length - 2; i++) expect(clearLine(layout, path![i], path![i + 1])).toBe(true);
        }
      }),
      { numRuns: 6 },
    );
  });

  it("walks no further than it must: a clear line is one leg", () => {
    const layout = layoutFloor(1, 1);
    // Straight out of the lift down the arrival aisle.
    const path = findPath(layout, ALCOVE, [0, -8.0]);
    expect(path).toEqual([ALCOVE, [0, -8.0]]);
  });
});

describe("AgentBrain", () => {
  const simulate = (seed: number, level: number, seconds: number) => {
    const layout = layoutFloor(seed, level);
    const claims = createClaims();
    const held = new Map<string, string>();
    const ctx = {
      layout,
      claim: (k: string, who: string) => {
        const ok = claims.claim(k, who);
        if (ok) held.set(k, who);
        return ok;
      },
      release: (k: string, who: string) => {
        claims.release(k, who);
        if (held.get(k) === who) held.delete(k);
      },
    };
    const brains = layout.desks.slice(0, 10).map((d, i) => new AgentBrain(`a${i}`, ctx, d, i % 2 === 0, mulberry32(seed * 31 + i)));
    const offFloor: string[] = [];
    for (let t = 0; t < seconds; t += 0.1) {
      for (const b of brains) {
        b.update(0.1);
        // While walking an agent is always on the floor, never inside furniture.
        if (b.clip === "walk" && !isWalkableIn(layout, b.pose.x, b.pose.z, NAV_MARGIN - 0.12)) offFloor.push(`${b.id} at ${b.pose.x.toFixed(2)},${b.pose.z.toFixed(2)}`);
      }
    }
    return { layout, brains, offFloor };
  };

  it("keeps walking agents on walkable ground", () => {
    for (const [seed, level] of [[1000, 1], [42, 3], [7, 12]]) expect(simulate(seed, level, 90).offFloor).toEqual([]);
  });

  it("seats busy agents at their own desks, facing the monitor", () => {
    const { layout, brains } = simulate(1000, 2, 40);
    brains.forEach((b, i) => {
      if (i % 2) return;
      const desk = layout.desks[i];
      expect(b.clip).toBe("sit");
      expect(b.pose.x).toBeCloseTo(desk.seat[0]);
      expect(b.pose.z).toBeCloseTo(desk.seat[1]);
      expect(Math.cos(b.pose.yaw - desk.facing)).toBeCloseTo(1);
    });
  });

  it("sends an agent to its desk when it turns busy, and gets it up when it turns idle", () => {
    const layout = layoutFloor(5, 4);
    const ctx = { layout, ...createClaims() };
    const desk = layout.desks[3];
    const b = new AgentBrain("x", ctx, desk, false, mulberry32(9));
    b.setBusy(true);
    for (let t = 0; t < 120 && !(b.clip === "sit" && Math.hypot(b.pose.x - desk.seat[0], b.pose.z - desk.seat[1]) < 1e-6); t += 0.1) b.update(0.1);
    expect(b.clip).toBe("sit");
    expect(b.pose.x).toBeCloseTo(desk.seat[0]);
    b.setBusy(false);
    let walked = false;
    for (let t = 0; t < 40; t += 0.1) {
      b.update(0.1);
      walked ||= b.clip === "walk";
    }
    expect(walked).toBe(true);
  });

  it("never lets two agents hold the same seat", () => {
    const layout = layoutFloor(77, 5);
    const claims = createClaims();
    expect(claims.claim("s", "a")).toBe(true);
    expect(claims.claim("s", "b")).toBe(false);
    claims.release("s", "b");
    expect(claims.claim("s", "b")).toBe(false);
    claims.release("s", "a");
    expect(claims.claim("s", "b")).toBe(true);
    expect(layout.spots!.length).toBeGreaterThan(0);
  });
});
