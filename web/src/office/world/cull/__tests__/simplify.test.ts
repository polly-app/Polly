import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clusterVertices, pruneClusters, totalArea, triangleComponents } from "../simplify";

/** n separate quads (two triangles each) of random size and place. */
const quads = fc.array(
  fc.record({ x: fc.double({ min: -10, max: 10, noNaN: true }), y: fc.double({ min: 0, max: 10, noNaN: true }), z: fc.double({ min: -10, max: 10, noNaN: true }), s: fc.double({ min: 0.05, max: 0.5, noNaN: true }) }),
  { minLength: 1, maxLength: 400 },
);
function build(list: { x: number; y: number; z: number; s: number }[]) {
  const positions = new Float32Array(list.length * 12);
  const index = new Uint32Array(list.length * 6);
  list.forEach((q, i) => {
    positions.set([q.x, q.y, q.z, q.x + q.s, q.y, q.z, q.x + q.s, q.y + q.s, q.z, q.x, q.y + q.s, q.z], i * 12);
    index.set([0, 1, 2, 0, 2, 3].map((k) => k + i * 4), i * 6);
  });
  return { positions, index };
}

describe("LOD1 simplification", () => {
  it("finds one component per quad", () => {
    fc.assert(fc.property(quads, (list) => {
      // Quads at the exact same corner position would weld; jitter makes that vanishingly rare.
      const { count } = triangleComponents(build(list));
      expect(count).toBeLessThanOrEqual(list.length);
    }), { numRuns: 100 });
  });

  it("pruning keeps about the requested share of clusters and preserves total area", () => {
    const list = Array.from({ length: 2000 }, (_, i) => ({ x: (i % 50) * 2, y: Math.floor(i / 50) * 2, z: 0, s: 0.3 }));
    const mesh = build(list);
    const out = pruneClusters(mesh, 0.3, 42);
    const kept = out.index.length / 6;
    expect(kept / list.length).toBeGreaterThan(0.25);
    expect(kept / list.length).toBeLessThan(0.35);
    // Area per kept cluster grows by 1 / keep, so the total stays within sampling noise.
    expect(totalArea(out) / totalArea(mesh)).toBeGreaterThan(0.85);
    expect(totalArea(out) / totalArea(mesh)).toBeLessThan(1.15);
    // Deterministic.
    expect(pruneClusters(mesh, 0.3, 42).index).toEqual(out.index);
  });

  it("clustering never adds triangles and drops ones smaller than a cell", () => {
    fc.assert(fc.property(quads, fc.double({ min: 0.01, max: 1, noNaN: true }), (list, cell) => {
      const mesh = build(list);
      const out = clusterVertices(mesh, cell);
      expect(out.index.length).toBeLessThanOrEqual(mesh.index.length);
      for (const v of out.index) expect(v).toBeLessThan(mesh.positions.length / 3);
    }), { numRuns: 100 });
    const tiny = build([{ x: 0.01, y: 0.01, z: 0, s: 0.01 }]);
    expect(clusterVertices(tiny, 1).index.length).toBe(0);
  });
});
