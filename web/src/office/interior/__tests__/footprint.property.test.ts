import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { boundsOf, distanceToBox, footprintFromBounds, pushOut, rectOfBox, turn } from "../footprint";
import { visualBlocker } from "../furniture";
import { layoutFor } from "../layouts";
import { visualBoundsOf } from "../visualBounds";

// Feature: office-performance-and-feel, Property 15: Rotated footprint matches visual bounds.

const num = (a: number, b: number) => fc.double({ min: a, max: b, noNaN: true });
const local = fc.record({ minX: num(-2, -0.05), maxX: num(0.05, 2), minZ: num(-2, -0.05), maxZ: num(0.05, 2) });
const QUARTER = Math.PI / 2;

/** Euclidean distance from a point to an oriented rectangle, by brute force over its edges. */
function bruteDistance(corners: [number, number][], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i];
    const [bx, bz] = corners[(i + 1) % 4];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

describe("footprintFromBounds", () => {
  it("puts every turned Visual_Bounds corner on the footprint's edge, with the same area", () => {
    fc.assert(
      fc.property(local, num(0.2, 3), fc.integer({ min: 0, max: 3 }), num(-10, 10), num(-10, 10), num(-Math.PI, Math.PI), (b, scale, q, x, z, yaw) => {
        const box = footprintFromBounds(b, scale, q * QUARTER, { x, z, yaw });
        // Visual_Bounds after the model's quarter turn and the scale: a w x d rectangle.
        const odd = q % 2 === 1;
        const w = (odd ? b.maxZ - b.minZ : b.maxX - b.minX) * scale;
        const d = (odd ? b.maxX - b.minX : b.maxZ - b.minZ) * scale;
        expect(4 * box.hx * box.hz).toBeCloseTo(w * d, 6);
        for (const [cx, cz] of [[b.minX, b.minZ], [b.maxX, b.minZ], [b.maxX, b.maxZ], [b.minX, b.maxZ]] as const) {
          const [mx, mz] = turn(cx, cz, q * QUARTER);
          const [px, pz] = turn(mx * scale, mz * scale, yaw);
          expect(Math.abs(distanceToBox(box, x + px, z + pz))).toBeLessThan(1e-6);
        }
      }),
    );
  });

  it("measures the Euclidean distance from any outside point", () => {
    fc.assert(
      fc.property(local, num(-Math.PI, Math.PI), num(-6, 6), num(-6, 6), (b, yaw, px, pz) => {
        const box = footprintFromBounds(b, 1, 0, { x: 0, z: 0, yaw });
        const corners = ([[-box.hx, -box.hz], [box.hx, -box.hz], [box.hx, box.hz], [-box.hx, box.hz]] as const).map(([cx, cz]) => {
          const [tx, tz] = turn(cx, cz, yaw);
          return [box.cx + tx, box.cz + tz] as [number, number];
        });
        const d = distanceToBox(box, px, pz);
        if (d > 0) expect(d).toBeCloseTo(bruteDistance(corners, px, pz), 6);
        else expect(-d).toBeLessThanOrEqual(bruteDistance(corners, px, pz) + 1e-9);
      }),
    );
  });

  it("pushes a point out to exactly the radius", () => {
    fc.assert(
      fc.property(local, num(-Math.PI, Math.PI), num(-3, 3), num(-3, 3), num(0.1, 0.6), (b, yaw, px, pz, r) => {
        const box = footprintFromBounds(b, 1, 0, { x: 1, z: -2, yaw });
        const out = pushOut(box, px, pz, r);
        if (out === null) expect(distanceToBox(box, px, pz)).toBeGreaterThanOrEqual(r - 1e-9);
        else expect(distanceToBox(box, out.x, out.z)).toBeCloseTo(r, 6);
      }),
    );
  });

  it("turns with the placement: quarter turns give exact axis rectangles, other turns an angle", () => {
    fc.assert(
      fc.property(local, fc.integer({ min: -4, max: 4 }), (b, q) => {
        const { rect, angle } = rectOfBox(footprintFromBounds(b, 1, 0, { x: 0, z: 0, yaw: q * QUARTER }));
        expect(angle).toBeUndefined();
        const odd = Math.abs(q) % 2 === 1;
        expect(rect.x1 - rect.x0).toBeCloseTo(odd ? b.maxZ - b.minZ : b.maxX - b.minX, 9);
      }),
    );
    const r = rectOfBox(footprintFromBounds({ minX: -1, maxX: 1, minZ: -0.5, maxZ: 0.5 }, 1, 0, { x: 0, z: 0, yaw: 0.3 }));
    expect(r.angle).toBeCloseTo(0.3, 9);
    const aabb = boundsOf({ rect: r.rect, height: 1, kind: "furniture", angle: r.angle });
    expect(aabb.x1).toBeGreaterThan(1);
  });

  it("gives every placed piece its Visual_Bounds, turned with it, at the visual height", () => {
    for (const level of [0, 1, 26, 27]) {
      for (const p of layoutFor(level, 1000).furniture) {
        const b = visualBlocker(p);
        if (!p.footprint) {
          expect(b).toBeNull();
          continue;
        }
        const v = visualBoundsOf(p.type);
        expect(b!.height).toBe(v.h);
        const area = (b!.rect.x1 - b!.rect.x0) * (b!.rect.z1 - b!.rect.z0);
        expect(area).toBeCloseTo((v.maxX - v.minX) * (v.maxZ - v.minZ), 6);
      }
    }
  });
});
