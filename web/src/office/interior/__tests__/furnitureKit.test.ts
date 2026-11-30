import { describe, expect, it } from "vitest";
import { FURNITURE_SIZE, FURNITURE_TRIANGLES } from "../furniture";
import { buildInstanceGroups, FURNITURE_TYPES, kitFor, triangleCount } from "../furnitureKit";
import { layoutFor } from "../layouts";
import { MODEL_SPECS } from "../modelKit";

describe("furniture kit", () => {
  it("has one geometry per furniture type within its triangle budget", () => {
    const kit = kitFor();
    for (const type of FURNITURE_TYPES) {
      const tris = triangleCount(kit.geometries[type]);
      // Replaced by its model (modelKit.ts): the kit's piece is not drawn.
      if (MODEL_SPECS[type] && !MODEL_SPECS[type]!.keepKit) continue;
      expect(tris, type).toBeGreaterThan(0);
      expect(tris, type).toBeLessThanOrEqual(FURNITURE_TRIANGLES[type]);
    }
    expect(Object.keys(FURNITURE_SIZE).sort()).toEqual([...FURNITURE_TYPES].sort());
  });

  it("stays inside each type's footprint and height", () => {
    const kit = kitFor();
    for (const type of FURNITURE_TYPES) {
      // Replaced by its model: the kit's own piece is not drawn, so its size does not matter.
      if (MODEL_SPECS[type] && !MODEL_SPECS[type]!.keepKit) continue;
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

  it("builds the kit once and gives the same object back", () => {
    expect(kitFor()).toBe(kitFor());
    expect(kitFor().geometries.desk).toBe(kitFor().geometries.desk);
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
