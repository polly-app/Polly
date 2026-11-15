import { describe, expect, it } from "vitest";
import { LOTS } from "../city";
import { HQ_GRID, HQ_SEED } from "../hqGrid";
import { mulberry32 } from "../noise";

describe("HQ_GRID", () => {
  it("matches a replay of mulberry32(31337) as buildTower draws it", () => {
    const r = mulberry32(31337);
    const floorH = 3.7 + r() * 0.5;
    const spandrel = r() < 0.3 ? 0.12 : 0.2 + r() * 0.15;
    expect(HQ_GRID.floorH).toBe(floorH);
    expect(HQ_GRID.spandrel).toBe(spandrel);
    expect(HQ_GRID.slab).toBeCloseTo(spandrel * floorH, 12);
    expect(HQ_GRID.lobbyH).toBe(7);
  });

  it("has the values the design relies on", () => {
    expect(HQ_GRID.floorH).toBeCloseTo(4.0472, 3);
    expect(HQ_GRID.slab).toBeCloseTo(0.4857, 3);
  });

  it("is the seed of the HQ lot, which is 34 x 34", () => {
    expect(HQ_SEED).toBe(31337);
    expect(LOTS[0].seed).toBe(HQ_SEED);
    expect(LOTS[0].style).toBe("hq");
    expect(LOTS[0].w).toBe(34);
    expect(LOTS[0].d).toBe(34);
  });
});
