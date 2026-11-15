// Feature: office-performance-and-feel, Property 2: Benchmark path determinism
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { benchmarkSegments, pathDuration, samplePath } from "../benchmarkPath";

const floors = fc.array(fc.integer({ min: 0, max: 27 }), { maxLength: 30 });

describe("benchmark path", () => {
  it("is a pure function of seed and path time", () => {
    fc.assert(
      fc.property(fc.integer(), floors, fc.double({ min: 0, max: 1, noNaN: true }), (seed, active, u) => {
        const segments = benchmarkSegments(active);
        const t = u * pathDuration(segments);
        const a = samplePath(seed, t, segments);
        const b = samplePath(seed, t, benchmarkSegments(active));
        expect(b.player).toEqual(a.player);
        expect(b.camera).toEqual(a.camera);
        expect(b.action).toBe(a.action);
      }),
      { numRuns: 200 },
    );
  });

  it("is outdoors (>= 10 s), then the walk-in, then one ride per active floor except the lobby", () => {
    fc.assert(
      fc.property(floors, (active) => {
        const segments = benchmarkSegments(active);
        const expected = [...new Set(active)].filter((l) => l !== 0).sort((a, b) => a - b);
        expect(segments[0].kind).toBe("outdoor");
        expect(segments[0].end - segments[0].start).toBeGreaterThanOrEqual(10);
        expect(segments[1].kind).toBe("walk-in");
        const rides = segments.slice(2);
        expect(rides.every((s) => s.kind === "ride")).toBe(true);
        expect(rides.map((s) => s.level)).toEqual(expected);
        for (let i = 1; i < segments.length; i++) expect(segments[i].start).toBe(segments[i - 1].end);
      }),
      { numRuns: 200 },
    );
  });

  it("outdoors, the player moves continuously at a jog", () => {
    fc.assert(
      fc.property(fc.integer(), fc.double({ min: 0, max: 11.9, noNaN: true }), (seed, t) => {
        const segments = benchmarkSegments([]);
        const a = samplePath(seed, t, segments).player;
        const b = samplePath(seed, t + 0.05, segments).player;
        const speed = Math.hypot(b.x - a.x, b.z - a.z) / 0.05;
        expect(speed).toBeLessThan(4.2);
      }),
      { numRuns: 100 },
    );
  });
});
