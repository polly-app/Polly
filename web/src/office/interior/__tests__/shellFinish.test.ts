import { describe, expect, it } from "vitest";
import { floorPatches } from "../floorZones";
import { insideOctagon } from "../geom";
import { layoutFor } from "../layouts";
import { liftFrame } from "../liftFrame";
import { triangleCount } from "../shellGeometry";
import { columnGeometry, coreCladding, fixtureGeometry, patchGeometry, raftGeometry, soffitGeometry } from "../shellFinish";
import { plateFor } from "../specialFloors";
import { clearHeight } from "../shell";

// Feature: hq-interior-redesign, Requirements 4 and 7: the shell finishes, one merged mesh each.

describe("shell finishes", () => {
  for (const level of [0, 1, 26, 27]) {
    it(`builds every finish of level ${level} as a few merged meshes within budget`, () => {
      const layout = layoutFor(level, 1000);
      const plate = plateFor(level);
      const h = clearHeight(level);
      const lights = fixtureGeometry(layout, h);
      const rafts = raftGeometry(layout, h);
      const clad = coreCladding(plate, h, 2.6);
      const parts = [lights, rafts.slats, rafts.glow, soffitGeometry(plate, h), columnGeometry(plate, h), clad.slats, clad.dark, clad.frame, ...Object.values(patchGeometry(layout))];
      const tris = parts.reduce((n, g) => n + (g ? triangleCount(g) : 0), 0);
      expect(tris).toBeLessThan(60000);
      expect(lights).not.toBeNull();
      // Light fixtures hang clear of the Core.
      const pos = lights!.getAttribute("position");
      const core = liftFrame(level).core;
      for (let i = 0; i < pos.count; i += 24) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        expect(x > core.x0 - 0.5 && x < core.x1 + 0.5 && z < core.z1 + 0.5).toBe(false);
      }
    });
  }

  it("lays smoked oak under the social zones of an office floor, inside the walls", () => {
    const patches = floorPatches(layoutFor(3, 1000));
    expect(patches.some((p) => p.finish === "smoked")).toBe(true);
    for (const p of patches) for (const [x, z] of p.polygon) expect(insideOctagon(x, z, -0.01)).toBe(true);
  });

  it("lays a terrazzo walkway from the lobby doorway to the lift", () => {
    const walk = floorPatches(layoutFor(0, 0)).find((p) => p.finish === "terrazzo")!;
    const zs = walk.polygon.map(([, z]) => z);
    expect(Math.min(...zs)).toBeLessThanOrEqual(liftFrame(0).liftLobby.z0 + 1e-9);
    expect(Math.max(...zs)).toBeGreaterThan(16.5);
  });
});
