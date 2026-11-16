// The furniture's baked shading (scripts/ao, `pnpm bake:ao`): the contact-shadow stamps that
// FloorShade draws, and the occlusion maps the models carry.

import { BoxGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Texture } from "three";
import { describe, expect, it } from "vitest";
import STAMPS from "../furnitureStamps.json";
import { FURNITURE_TYPES, kitFor } from "../furnitureKit";
import { MODEL_SPECS, prepareModel } from "../modelKit";
import type { FurnitureType } from "../types";
import { visualBoundsOf } from "../visualBounds";

type Stamp = { rect: [number, number, number, number]; size: [number, number]; shade: string };
const stamps = (STAMPS as unknown as { types: Partial<Record<FurnitureType, Stamp>> }).types;

/** Pieces that cast no stamp: rugs lie flat, a monitor stands on a desk. */
const UNSTAMPED: ReadonlySet<FurnitureType> = new Set(["rug", "rugAlt", "rugLarge", "monitor"]);

describe("contact-shadow stamps", () => {
  it("cover every piece that stands on the floor", () => {
    const missing = FURNITURE_TYPES.filter((t) => !UNSTAMPED.has(t) && !stamps[t]);
    expect(missing).toEqual([]);
  });

  it("decode to their size and reach round the piece", () => {
    for (const [type, s] of Object.entries(stamps) as [FurnitureType, Stamp][]) {
      const [w, h] = s.size;
      expect(atob(s.shade).length, type).toBe(w * h);
      const v = visualBoundsOf(type);
      const [x0, z0, x1, z1] = s.rect;
      expect(x0, type).toBeLessThan(v.minX);
      expect(z0, type).toBeLessThan(v.minZ);
      expect(x1, type).toBeGreaterThan(v.maxX);
      expect(z1, type).toBeGreaterThan(v.maxZ);
      // Faded out at the edge: no stamp shows its rectangle.
      const bytes = atob(s.shade);
      for (const i of [0, w - 1, (h - 1) * w, h * w - 1]) expect(bytes.charCodeAt(i), type).toBeLessThan(8);
    }
  });

  it("were baked from kit pieces that are the same shape in both themes", () => {
    for (const type of FURNITURE_TYPES) {
      if (!stamps[type] || (MODEL_SPECS[type] && !MODEL_SPECS[type]!.keepKit)) continue;
      const a = kitFor("default").geometries[type];
      const b = kitFor("halloween").geometries[type];
      a.computeBoundingBox();
      b.computeBoundingBox();
      expect(b.boundingBox!.equals(a.boundingBox!), type).toBe(true);
    }
  });
});

describe("occlusion maps on models", () => {
  /** A one-mesh "file" whose material has an occlusion map on `channel`, its unwrap in uv or uv1. */
  function file(channel: 0 | 1, name: string) {
    const g = new BoxGeometry(1.6, 0.75, 0.8).toNonIndexed();
    const unwrap = new Float32Array(g.getAttribute("position").count * 2).map((_, i) => (i % 7) / 7);
    g.deleteAttribute("uv");
    g.setAttribute(channel === 0 ? "uv" : "uv1", new Float32BufferAttribute(unwrap, 2));
    const ao = new Texture();
    ao.channel = channel;
    const m = new MeshStandardMaterial({ name, aoMap: ao });
    const scene = new Group();
    scene.add(new Mesh(g, m));
    return { scene, unwrap, ao };
  }

  it("keep the unwrap in uv1 when the asset pipeline moved it to uv", () => {
    // The desk's top is swapped for the oak surface, which lays its own uv (boxUV).
    const { scene, unwrap, ao } = file(0, "wire_200200200");
    const [part] = prepareModel("desk", MODEL_SPECS.desk!, "default", scene);
    const mat = part.material as MeshStandardMaterial;
    expect(mat.aoMap).toBe(ao);
    expect(ao.channel).toBe(1);
    const uv1 = part.geometry.getAttribute("uv1");
    expect(uv1).toBeDefined();
    expect(Array.from(uv1.array as Float32Array)).toEqual(Array.from(unwrap));
  });

  it("give a shared surface a per-model copy that carries the map", () => {
    const { scene, ao } = file(1, "wire_200200200");
    const [part] = prepareModel("desk", MODEL_SPECS.desk!, "halloween", scene);
    const mat = part.material as MeshStandardMaterial;
    expect(mat.aoMap).toBe(ao);
    expect(mat.aoMapIntensity).toBeGreaterThan(0);
  });
});
