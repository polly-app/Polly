// Interior textures and surfaces: texture naming, and the surfaces' finishes. (The files themselves
// are checked in scripts/textures/__tests__.)
import { describe, expect, it } from "vitest";
import { textureKey } from "../interiorTextures";
import { SURFACES, surfaceMaterial } from "../surfaces";

describe("interior textures", () => {
  it("names a texture by its file", () => {
    expect(textureKey("./textures/interior/oak_veneer_01_diff.jpg")).toBe("oak_veneer_01_diff");
    expect(textureKey("/a/b/leather_nor.webp")).toBe("leather_nor");
  });

  it("builds every surface once, with a roughness", () => {
    for (const s of SURFACES) {
      const a = surfaceMaterial(s);
      expect(surfaceMaterial(s), s).toBe(a);
      expect(a.roughness, s).toBeGreaterThan(0);
    }
  });

  it("keeps matte and gloss apart", () => {
    const r = (s: (typeof SURFACES)[number]) => surfaceMaterial(s).roughness;
    // Untextured surfaces: their roughness is the finish itself.
    expect(r("lacquer")).toBeLessThan(0.3);
    expect(r("whiteTop")).toBeLessThan(0.35);
    expect(r("painted")).toBeGreaterThan(0.6);
    expect(surfaceMaterial("metal").metalness).toBe(1);
    expect(surfaceMaterial("powder").metalness).toBe(0);
  });
});
