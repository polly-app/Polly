import { BoxGeometry, BufferAttribute } from "three";
import { describe, expect, it } from "vitest";
import { SKY_ENV } from "../skyEnv";
import { addFinish, finishOf } from "../towerSurface";
import { COL } from "../towerParts";

describe("tower finishes", () => {
  it("makes aluminium a reflective metal and leaves paint matte", () => {
    const [metal, rough] = finishOf(COL.aluminium.r, COL.aluminium.g, COL.aluminium.b);
    expect(metal).toBeGreaterThan(0.4);
    expect(rough).toBeLessThan(0.4);
    expect(finishOf(COL.hedge.r, COL.hedge.g, COL.hedge.b)).toEqual([0, 0.78]);
  });

  it("writes one finish per vertex, read from the vertex colour", () => {
    const g = new BoxGeometry(1, 1, 1);
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set((i < n / 2 ? COL.steel : COL.concrete).toArray(), i * 3);
    g.setAttribute("color", new BufferAttribute(colors, 3));
    const surf = addFinish(g).getAttribute("aSurf");
    expect(surf.count).toBe(n);
    expect(surf.getX(0)).toBeGreaterThan(0.5);
    expect(surf.getX(n - 1)).toBe(0);
  });
});

describe("sky environment target", () => {
  it("is laid out like a PMREM texture before any capture, so materials compile once", () => {
    const t = SKY_ENV.texture as typeof SKY_ENV.texture & { isPMREMTexture?: boolean; mipmaps: unknown[] };
    expect(t.isPMREMTexture).toBe(true);
    expect(t.mipmaps.length).toBe(SKY_ENV.maxLod + 1);
    expect(SKY_ENV.ready.value).toBe(0);
  });
});
