// Feature: office-performance-and-feel, Property 8: Cascade fit, texel size and snapping
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CASCADE, fitCascade, lightBasis, toLightSpace } from "../cascadeFit";

const sun = fc
  .record({
    x: fc.double({ min: -1, max: 1, noNaN: true }),
    y: fc.double({ min: 0.25, max: 1, noNaN: true }),
    z: fc.double({ min: -1, max: 1, noNaN: true }),
  });
const player = fc.record({
  x: fc.double({ min: -300, max: 300, noNaN: true }),
  y: fc.double({ min: 0, max: 120, noNaN: true }),
  z: fc.double({ min: -300, max: 300, noNaN: true }),
});
// Explore_Mode range: the follow camera stays within a few metres of the player.
const offset = fc.record({
  x: fc.double({ min: -10, max: 10, noNaN: true }),
  y: fc.double({ min: -2, max: 8, noNaN: true }),
  z: fc.double({ min: -10, max: 10, noNaN: true }),
});
const isWhole = (v: number) => Math.abs(v - Math.round(v)) < 1e-6;

describe("Property 8: cascade fit, texel size and snapping", () => {
  it("covers the Near_Zone around the camera and the player, with small texels", () => {
    fc.assert(
      fc.property(player, offset, sun, fc.double({ min: 0, max: Math.PI * 2, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), (p, o, dir, az, el) => {
        const cam = { x: p.x + o.x, y: p.y + o.y, z: p.z + o.z };
        const fit = fitCascade(cam, p, dir, CASCADE);
        expect(fit.texel).toBeLessThanOrEqual(0.08);
        const b = lightBasis(dir);
        const inside = (q: { x: number; y: number; z: number }) => {
          const l = toLightSpace(q, b);
          return Math.max(Math.abs(l.x - fit.centerLs.x), Math.abs(l.y - fit.centerLs.y)) <= fit.halfExtent + 1e-9;
        };
        expect(inside(p)).toBe(true);
        // A point on the Near_Zone sphere around the camera.
        const r = CASCADE.nearZone;
        const q = { x: cam.x + r * Math.cos(el) * Math.cos(az), y: cam.y + r * Math.sin(el), z: cam.z + r * Math.cos(el) * Math.sin(az) };
        expect(inside(q)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("snapped centres of any two fits differ by whole texels", () => {
    fc.assert(
      fc.property(player, player, offset, sun, (p1, p2, o, dir) => {
        const a = fitCascade({ x: p1.x + o.x, y: p1.y + o.y, z: p1.z + o.z }, p1, dir, CASCADE);
        const b = fitCascade(p2, p2, dir, CASCADE);
        expect(a.texel).toBe(b.texel);
        expect(isWhole((a.centerLs.x - b.centerLs.x) / a.texel)).toBe(true);
        expect(isWhole((a.centerLs.y - b.centerLs.y) / a.texel)).toBe(true);
        expect(isWhole(a.centerLs.x / a.texel) && isWhole(a.centerLs.y / a.texel)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
