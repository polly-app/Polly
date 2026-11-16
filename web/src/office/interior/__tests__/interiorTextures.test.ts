// Interior textures and surfaces: texture naming, and every surface built in both themes with the
// same shader features, so a theme switch compiles nothing new. (The files themselves are checked
// in scripts/textures/__tests__.)
import { describe, expect, it } from "vitest";
import { textureKey } from "../interiorTextures";
import { SURFACES, surfaceMaterial } from "../surfaces";

describe("interior textures", () => {
  it("names a texture by its file", () => {
    expect(textureKey("./textures/interior/oak_veneer_01_diff.jpg")).toBe("oak_veneer_01_diff");
    expect(textureKey("/a/b/leather_nor.webp")).toBe("leather_nor");
  });

  it("builds every surface in both themes with the same features", () => {
    for (const s of SURFACES) {
      const a = surfaceMaterial("default", s);
      const b = surfaceMaterial("halloween", s);
      expect([b.vertexColors, b.transparent, b.metalness > 0, !!b.emissiveMap, b.toneMapped], s).toEqual([a.vertexColors, a.transparent, a.metalness > 0, !!a.emissiveMap, a.toneMapped]);
      expect(a.roughness, s).toBeGreaterThan(0);
    }
  });

  it("keeps matte and gloss apart", () => {
    const r = (s: (typeof SURFACES)[number]) => surfaceMaterial("default", s).roughness;
    // Untextured surfaces: their roughness is the finish itself.
    expect(r("lacquer")).toBeLessThan(0.3);
    expect(r("whiteTop")).toBeLessThan(0.35);
    expect(r("painted")).toBeGreaterThan(0.6);
    expect(surfaceMaterial("default", "metal").metalness).toBe(1);
    expect(surfaceMaterial("default", "powder").metalness).toBe(0);
  });
});
