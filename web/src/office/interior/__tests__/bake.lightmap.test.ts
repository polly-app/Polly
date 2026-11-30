import { gameRoomLights } from "../bake/fixtures";
import { describe, expect, it } from "vitest";
import { BoxGeometry, PlaneGeometry } from "three";
import { ATLAS, BAKE_TYPES, bakedShell, bakeTypeFor, DOOR_TOP } from "../bake/bakeScene";
import { MANIFEST } from "../bake/lightmaps";
import { PAD, unwrap } from "../bake/unwrap";
import { HQ_SEED_DEFAULT } from "../dimensions";
import { insideOctagon } from "../geom";
import { layoutFor } from "../layouts";
import { liftFrame } from "../liftFrame";
import { plateFor } from "../specialFloors";

// Baked interior light: the lightmap UVs, the fixtures and the committed bake.

/** Texel rectangle of each triangle's uv1 bounds. */
function texelBoxes(uv: ArrayLike<number>, w: number, h: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < uv.length; i += 6) {
    const us = [uv[i], uv[i + 2], uv[i + 4]].map((u) => u * w);
    const vs = [uv[i + 1], uv[i + 3], uv[i + 5]].map((v) => v * h);
    out.push([Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)]);
  }
  return out;
}

describe("lightmap unwrap", () => {
  it("keeps every chart inside the atlas with its margin, and charts apart", () => {
    const parts = [
      { geometry: new BoxGeometry(2, 1, 0.5) },
      { geometry: new PlaneGeometry(6, 4).rotateX(-Math.PI / 2) },
      { geometry: new BoxGeometry(0.04, 3, 0.09), density: 0.5 },
    ];
    const r = unwrap(parts, 256, 256);
    // Each face (two triangles of a box side, or the whole plane) is one chart: its texel box, by
    // the bounds of its triangles, must stay inside the margin and clear of every other face's.
    const faces: [number, number, number, number][] = [];
    for (const g of r.geometries) {
      const boxes = texelBoxes(g.getAttribute("uv1").array, 256, 256);
      const per = g === r.geometries[1] ? boxes.length : 2;
      for (let i = 0; i < boxes.length; i += per) {
        const group = boxes.slice(i, i + per);
        faces.push([Math.min(...group.map((b) => b[0])), Math.min(...group.map((b) => b[1])), Math.max(...group.map((b) => b[2])), Math.max(...group.map((b) => b[3]))]);
      }
    }
    for (const [u0, v0, u1, v1] of faces) {
      expect(u0).toBeGreaterThanOrEqual(PAD - 1e-6);
      expect(v0).toBeGreaterThanOrEqual(PAD - 1e-6);
      expect(u1).toBeLessThanOrEqual(256 - PAD + 1e-6);
      expect(v1).toBeLessThanOrEqual(256 - PAD + 1e-6);
    }
    for (let i = 0; i < faces.length; i++)
      for (let j = i + 1; j < faces.length; j++) {
        const [a, b] = [faces[i], faces[j]];
        const apart = a[2] + 2 * PAD <= b[0] + 1e-6 || b[2] + 2 * PAD <= a[0] + 1e-6 || a[3] + 2 * PAD <= b[1] + 1e-6 || b[3] + 2 * PAD <= a[1] + 1e-6;
        expect(apart, `faces ${i} and ${j} overlap`).toBe(true);
      }
    // A box has 6 charts and a plane 1: 13 in all.
    expect(r.charts).toBe(13);
    // The plane's chart maps x, z straight onto the atlas.
    const plane = r.planes[1]!;
    expect(plane.su).toBeGreaterThan(0);
    expect(plane.sv).toBeGreaterThan(0);
  });

  it("is deterministic and reproduces its packing from the recorded texel size", () => {
    const a = bakedShell("office");
    const b = bakedShell("office", a.texel);
    expect(b.layoutKey).toBe(a.layoutKey);
    const ua = a.parts[0].geometry.getAttribute("uv1").array;
    const ub = b.parts[0].geometry.getAttribute("uv1").array;
    expect(Array.from(ub)).toEqual(Array.from(ua));
  });
});

describe("baked shells", () => {
  for (const type of BAKE_TYPES) {
    it(`unwraps the ${type} shell at no more than 8 cm per texel`, () => {
      const shell = bakedShell(type);
      expect(shell.texel).toBeLessThanOrEqual(0.08);
      expect(shell.fill).toBeGreaterThan(0.5);
      const [w, h] = ATLAS[type];
      for (const { geometry } of shell.parts) {
        const uv = geometry.getAttribute("uv1").array;
        for (let i = 0; i < uv.length; i += 2) {
          expect(uv[i] * w).toBeGreaterThanOrEqual(PAD - 1e-3);
          expect(uv[i + 1] * h).toBeLessThanOrEqual(h - PAD + 1e-3);
        }
      }
    });

    it(`places the ${type} fixtures under the ceiling, inside the glass and clear of the Core`, () => {
      const shell = bakedShell(type);
      const plate = plateFor(shell.level);
      const core = liftFrame(shell.level).core;
      expect(shell.fixtures.emitters.length).toBeGreaterThan(10);
      // The Meeting floor's slat screens carry a hidden uplight on their head rails.
      const slatTops = (layoutFor(shell.level, HQ_SEED_DEFAULT).features ?? []).filter((f) => f.finish === "slats");
      const onSlats = (x: number, y: number, z: number) => slatTops.some((f) => Math.abs(y - f.y1) < 0.05 && x >= f.rect.x0 && x <= f.rect.x1 && z >= f.rect.z0 && z <= f.rect.z1);
      // The Game Room's bowling lane lights its pin deck from under the masking unit.
      const lanes = layoutFor(shell.level, HQ_SEED_DEFAULT).furniture.filter((f) => f.type === "bowlingLane");
      const onLane = (x: number, z: number) => lanes.some((l) => l.footprint && x >= l.footprint.x0 && x <= l.footprint.x1 && z >= l.footprint.z0 && z <= l.footprint.z1);
      // The Game Room's pendants, pool lamp and lamps hang or stand lower: their bulbs are their own (gameRoomLights).
      const hung = new Set(gameRoomLights(layoutFor(shell.level, HQ_SEED_DEFAULT), shell.height).filter((e) => e.role === "pendant" || e.role === "lamp").map((e) => e.at.join(",")));
      for (const e of shell.fixtures.emitters) {
        const [x, y, z] = e.at;
        expect(y).toBeLessThan(shell.height);
        if (!onSlats(x, y, z) && !onLane(x, z) && !hung.has(e.at.join(","))) expect(y).toBeGreaterThan(shell.height - 0.5);
        expect(insideOctagon(x, z, 0.3, plate)).toBe(true);
        const inCore = x > core.x0 + 0.01 && x < core.x1 - 0.01 && z > core.z0 + 0.01 && z < core.z1 - 0.01;
        expect(inCore, JSON.stringify(e)).toBe(false);
      }
    });
  }

  it("maps every level to its bake type", () => {
    expect(bakeTypeFor(0)).toBe("lobby");
    for (let l = 1; l <= 25; l++) expect(bakeTypeFor(l)).toBe("office");
    expect(bakeTypeFor(26)).toBe("amenity");
    expect(bakeTypeFor(27)).toBe("ceo");
    expect(bakeTypeFor(28)).toBe("meeting");
    expect(bakeTypeFor(29)).toBe("office");
  });

  it("uses the lift's door height for the Core cladding", async () => {
    const { LEAF_H } = await import("../Lift");
    expect(DOOR_TOP).toBe(LEAF_H);
  });
});

describe("committed bake", () => {
  // Fails when the shell, the fixtures or the unwrap changed without a re-bake: run `pnpm bake`.
  for (const type of BAKE_TYPES) {
    it(`has a current ${type} lightmap`, () => {
      const entry = MANIFEST.types[type];
      expect(entry, `no ${type} bake: run \`pnpm bake\` in web/`).toBeDefined();
      expect(bakedShell(type, entry!.texel).layoutKey, `the ${type} bake is stale: run \`pnpm bake\` in web/`).toBe(entry!.layoutKey);
      expect(entry!.size).toEqual(ATLAS[type]);
      expect(entry!.file).toBe(`${type}.webp`);
    });
  }
});
