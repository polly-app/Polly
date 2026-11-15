import { describe, expect, it } from "vitest";
import { FURNITURE_SIZE, FURNITURE_TRIANGLES } from "../furniture";
import { buildInstanceGroups, FURNITURE_TYPES, kitFor, triangleCount } from "../furnitureKit";
import { layoutFor } from "../layouts";
import type { FurnitureType } from "../types";

const NEW_TYPES: FurnitureType[] = ["executiveDesk", "wallScreen", "coffeeTable", "diningTable", "gameTable", "arcadeCabinet"];

describe("furniture kit", () => {
  it("has one geometry per furniture type within its triangle budget, and the six new types within 200", () => {
    for (const theme of ["default", "halloween"] as const) {
      const kit = kitFor(theme);
      for (const type of FURNITURE_TYPES) {
        const tris = triangleCount(kit.geometries[type]);
        expect(tris, type).toBeGreaterThan(0);
        expect(tris, type).toBeLessThanOrEqual(FURNITURE_TRIANGLES[type]);
      }
      for (const type of NEW_TYPES) expect(triangleCount(kit.geometries[type]), type).toBeLessThanOrEqual(200);
    }
    expect(Object.keys(FURNITURE_SIZE).sort()).toEqual([...FURNITURE_TYPES].sort());
  });

  it("stays inside each type's footprint and height", () => {
    const kit = kitFor("default");
    for (const type of FURNITURE_TYPES) {
      const g = kit.geometries[type];
      g.computeBoundingBox();
      const box = g.boundingBox!;
      const { w, d, h } = FURNITURE_SIZE[type];
      expect(box.min.x, type).toBeGreaterThanOrEqual(-w / 2 - 1e-6);
      expect(box.max.x, type).toBeLessThanOrEqual(w / 2 + 1e-6);
      expect(box.min.z, type).toBeGreaterThanOrEqual(-d / 2 - 1e-6);
      expect(box.max.z, type).toBeLessThanOrEqual(d / 2 + 1e-6);
      expect(box.min.y, type).toBeGreaterThanOrEqual(-1e-6);
      // A monitor is built on its desk, so it is as tall as the desk plus itself.
      expect(box.max.y, type).toBeLessThanOrEqual((type === "monitor" ? 0.75 + h : h) + 1e-6);
    }
  });

  it("builds a kit once per theme and gives the same object back", () => {
    expect(kitFor("default")).toBe(kitFor("default"));
    expect(kitFor("halloween")).toBe(kitFor("halloween"));
    expect(kitFor("default")).not.toBe(kitFor("halloween"));
    expect(kitFor("default").geometries.desk).toBe(kitFor("default").geometries.desk);
  });

  it("groups placements by type, one group per type, counts adding up", () => {
    for (const level of [0, 26, 27]) {
      const layout = layoutFor(level, 0);
      const groups = buildInstanceGroups(layout);
      expect(new Set(groups.map((g) => g.type)).size).toBe(groups.length);
      expect(groups.reduce((n, g) => n + g.matrices.length, 0)).toBe(layout.furniture.length);
      for (const g of groups) for (const m of g.matrices) expect(m).toHaveLength(16);
    }
  });

  it("turns a placement by quarter turns about +y and moves it to (x, 0, z)", () => {
    const [group] = buildInstanceGroups({
      ...layoutFor(27, 0),
      furniture: [{ type: "sofa", x: 2, z: 3, rot: 1, cell: "lounge", footprint: null, height: 0.8 }],
    });
    expect(group.matrices[0]).toEqual([0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 2, 0, 3, 1]);
  });
});
