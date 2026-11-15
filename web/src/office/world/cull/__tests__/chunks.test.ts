import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildChunks, CHUNK_SIZE, singleUnits } from "../chunks";

const items = fc.array(
  fc.record({
    x: fc.double({ min: -400, max: 400, noNaN: true }),
    y: fc.double({ min: -5, max: 30, noNaN: true }),
    z: fc.double({ min: -400, max: 400, noNaN: true }),
    r: fc.double({ min: 0, max: 4, noNaN: true }),
  }),
  { maxLength: 300 },
);

describe("chunks", () => {
  it("puts every instance in exactly one chunk, inside the chunk's sphere and grid cell", () => {
    fc.assert(
      fc.property(items, (list) => {
        const c = buildChunks(list);
        expect(c.start[c.count]).toBe(list.length);
        expect([...c.order].sort((a, b) => a - b)).toEqual(list.map((_, i) => i));
        for (let k = 0; k < c.count; k++) {
          const cx = c.centers[k * 3], cy = c.centers[k * 3 + 1], cz = c.centers[k * 3 + 2];
          const cells = new Set<string>();
          for (let j = c.start[k]; j < c.start[k + 1]; j++) {
            const it = list[c.order[j]];
            expect(Math.hypot(it.x - cx, it.y - cy, it.z - cz) + it.r).toBeLessThanOrEqual(c.radii[k]);
            cells.add(`${Math.floor(it.x / CHUNK_SIZE)},${Math.floor(it.z / CHUNK_SIZE)}`);
          }
          expect(cells.size).toBe(1);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("single units keep one instance per unit", () => {
    const u = singleUnits([{ x: 1, y: 2, z: 3, r: 4 }, { x: 5, y: 6, z: 7, r: 8 }]);
    expect(u.count).toBe(2);
    expect([...u.start]).toEqual([0, 1, 2]);
    expect([...u.radii]).toEqual([4, 8]);
  });
});
