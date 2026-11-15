// Feature: office-performance-and-feel, Property 5: Shadow casters outside the view are kept
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { selectAll, selectShadowCasters } from "../lodSelect";
import { CASCADE, cascadePlanes, fitCascade, lightBasis, toLightSpace } from "../../shadows/cascadeFit";
import { cameraPose, frustumOf, samplePoints, sphere, unitSet } from "./frustum";

const sun = fc.record({
  x: fc.double({ min: -1, max: 1, noNaN: true }),
  y: fc.double({ min: 0.3, max: 1, noNaN: true }),
  z: fc.double({ min: -1, max: 1, noNaN: true }),
});

describe("Property 5: shadow casters outside the view are kept", () => {
  it("selects every unit that meets the cascade volume, in view or not", () => {
    fc.assert(
      fc.property(cameraPose, sun, fc.array(sphere, { maxLength: 60 }), (pose, dir, spheres) => {
        const player = { x: pose.x + 2, y: pose.y - 1, z: pose.z + 2 };
        const fit = fitCascade(pose, player, dir, CASCADE);
        const b = lightBasis(dir);
        const planes = cascadePlanes(fit, b);
        const units = unitSet(spheres);
        const n = spheres.length;
        const casters = new Uint8Array(n);
        selectShadowCasters(planes, units, casters);
        // The camera frustum must not matter: run the camera selection too and ignore it.
        const out = { lod: new Uint8Array(n), next: new Uint8Array(n), visible: new Uint8Array(n), fade: new Float32Array(n) };
        selectAll({ ...pose, planes: frustumOf(pose).packed }, units, new Uint8Array(n), { near: 25, far: 80, band: 2, hysteresis: 1 }, out);
        const pz = fit.centerLs.z + CASCADE.lightDistance;
        spheres.forEach((_, i) => {
          const s = { x: units.centers[i * 3], y: units.centers[i * 3 + 1], z: units.centers[i * 3 + 2], r: units.radii[i] };
          const inBox = samplePoints(s).some(([x, y, z]) => {
            const p = toLightSpace({ x, y, z }, b);
            return (
              Math.abs(p.x - fit.centerLs.x) <= fit.halfExtent &&
              Math.abs(p.y - fit.centerLs.y) <= fit.halfExtent &&
              p.z >= pz - CASCADE.far &&
              p.z <= pz - CASCADE.near
            );
          });
          if (inBox) expect(casters[i]).toBe(1);
          const c = toLightSpace(s, b);
          const away = Math.max(Math.abs(c.x - fit.centerLs.x), Math.abs(c.y - fit.centerLs.y)) - fit.halfExtent;
          if (away > s.r * 1.0001 + 1e-3) expect(casters[i]).toBe(0);
        });
      }),
      { numRuns: 200 },
    );
  });
});
