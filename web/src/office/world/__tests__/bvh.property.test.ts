// Feature: office-performance-and-feel, Property 14: BVH equivalence
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { boxEnter, build, type Bvh, raycastBvh, triHit } from "../bvhBuild";
import { enqueue, groupBuilt, whenGroupBuilt } from "../colliderQueue";

// Centimetre grid: realistic geometry, no denormals.
const coord = fc.integer({ min: -2500, max: 2500 }).map((v) => v / 100);
const far = fc.integer({ min: -6000, max: 6000 }).map((v) => v / 100);
const unit = fc.integer({ min: -100, max: 100 }).map((v) => v / 100);
const triangle = fc.tuple(coord, coord, coord, coord, coord, coord, coord, coord, coord);
const soup = fc.array(triangle, { minLength: 1, maxLength: 250 }).map((ts) => Float32Array.from(ts.flat()));
const ray = fc.record({
  o: fc.tuple(far, far, far),
  d: fc.tuple(unit, unit, unit).filter(([x, y, z]) => Math.hypot(x, y, z) > 0.05),
});

function cast(bvh: Bvh, r: { o: number[]; d: number[] }, max = 200) {
  const l = Math.hypot(r.d[0], r.d[1], r.d[2]);
  const [dx, dy, dz] = r.d.map((v) => v / l);
  return raycastBvh(bvh, r.o[0], r.o[1], r.o[2], dx, dy, dz, 1 / (dx || 1e-12), 1 / (dy || 1e-12), 1 / (dz || 1e-12), max);
}

function brute(tris: Float32Array, r: { o: number[]; d: number[] }, max = 200) {
  const l = Math.hypot(r.d[0], r.d[1], r.d[2]);
  const [dx, dy, dz] = r.d.map((v) => v / l);
  let best = max;
  for (let i = 0; i < tris.length; i += 9) best = Math.min(best, triHit(tris, i, r.o[0], r.o[1], r.o[2], dx, dy, dz));
  return best;
}

let seq = 0;

describe("Property 14: BVH equivalence", () => {
  it("a BVH built through the background queue answers rays exactly like a synchronous build", async () => {
    await fc.assert(
      fc.asyncProperty(soup, fc.array(ray, { minLength: 1, maxLength: 20 }), async (tris, rays) => {
        const sync = build(tris.slice());
        const group = `g${++seq}`;
        let queued: Bvh | null = null;
        enqueue({}, { triangles: () => tris.slice(), done: (b) => (queued = b), group });
        await whenGroupBuilt(group);
        expect(groupBuilt(group)).toBe(true);
        expect(queued).not.toBeNull();
        for (const r of rays) {
          const a = cast(sync, r);
          expect(cast(queued!, r)).toBe(a);
          // And both agree with testing every triangle (ignoring rays that start on a surface).
          const b = brute(tris, r);
          if (b > 1e-3) expect(Math.abs(a - b)).toBeLessThan(1e-4);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("the box fallback is never farther than the true hit", () => {
    fc.assert(
      fc.property(soup, ray, (tris, r) => {
        const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        for (let i = 0; i < tris.length; i += 3) {
          for (let k = 0; k < 3; k++) {
            box[k] = Math.min(box[k], tris[i + k]);
            box[k + 3] = Math.max(box[k + 3], tris[i + k]);
          }
        }
        const l = Math.hypot(r.d[0], r.d[1], r.d[2]);
        const [dx, dy, dz] = r.d.map((v) => v / l);
        const hit = brute(tris, r);
        const enter = boxEnter(box, 0, r.o[0], r.o[1], r.o[2], 1 / (dx || 1e-12), 1 / (dy || 1e-12), 1 / (dz || 1e-12), 200);
        if (hit > 1e-3 && hit < 200) expect(enter).toBeLessThanOrEqual(hit + 1e-4);
      }),
      { numRuns: 300 },
    );
  });
});
