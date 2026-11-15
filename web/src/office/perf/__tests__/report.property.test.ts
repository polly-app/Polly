// Feature: office-performance-and-feel, Property 3: Benchmark report round trip
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type BenchmarkReport, buildReport, LONG_FRAME_MS, parseReport, type SegmentSamples, serializeReport } from "../report";

// JSON has no -0, NaN or Infinity: keep generated numbers in what a real report can hold.
const num = fc.double({ min: -1e9, max: 1e9, noNaN: true, noDefaultInfinity: true }).map((v) => (Object.is(v, -0) ? 0 : v));
const count = fc.nat({ max: 1e7 });
const kind = fc.constantFrom("outdoor" as const, "walk-in" as const, "ride" as const);
const span = fc.record({ count, totalMs: num, maxMs: num });

const segment = fc.record(
  {
    id: fc.string(),
    kind,
    avgFps: num,
    frameP95: num,
    longestFrame: num,
    longFrames: count,
    peakDrawCalls: count,
    peakTriangles: count,
    textures: count,
    textureMemoryBytes: count,
    programsAtStart: count,
    programsAtEnd: count,
    spans: fc.dictionary(fc.string({ minLength: 1 }).filter((k) => k !== "__proto__"), span),
  },
  { requiredKeys: ["id", "kind", "avgFps", "frameP95", "longestFrame", "longFrames", "peakDrawCalls", "peakTriangles", "textures", "textureMemoryBytes", "programsAtStart", "programsAtEnd"] },
);

const report: fc.Arbitrary<BenchmarkReport> = fc.record({
  version: fc.constant(1 as const),
  seed: fc.integer(),
  theme: fc.constantFrom("default" as const, "halloween" as const),
  window: fc.record({ width: count, height: count, dpr: num }),
  displayRate: num,
  frameBudget: num,
  surface: fc.constantFrom("release" as const, "dev" as const, "browser" as const),
  segments: fc.array(segment, { maxLength: 8 }),
  dprChanges: fc.array(fc.record({ pathTime: num, from: num, to: num }), { maxLength: 6 }),
});

describe("benchmark report", () => {
  it("survives a serialise/parse round trip", () => {
    fc.assert(
      fc.property(report, (r) => {
        expect(parseReport(serializeReport(r))).toEqual(r);
      }),
      { numRuns: 200 },
    );
  });

  it("serialises equal reports to the same text whatever the key order", () => {
    fc.assert(
      fc.property(report, (r) => {
        const shuffled = Object.fromEntries(Object.entries(r).reverse()) as BenchmarkReport;
        expect(serializeReport(shuffled)).toBe(serializeReport(r));
      }),
      { numRuns: 100 },
    );
  });

  it("counts long frames and the longest frame per segment", () => {
    const samples = fc.record({
      id: fc.string(),
      kind,
      frameTimes: fc.array(fc.double({ min: 0.1, max: 2000, noNaN: true }), { maxLength: 300 }),
      peakDrawCalls: count,
      peakTriangles: count,
      textures: count,
      textureMemoryBytes: count,
      programsAtStart: count,
      programsAtEnd: count,
    });
    fc.assert(
      fc.property(fc.array(samples, { maxLength: 6 }), (segs: SegmentSamples[]) => {
        const r = buildReport({ seed: 1, theme: "default", window: { width: 1, height: 1, dpr: 1 }, displayRate: 60, frameBudget: 16.6, surface: "browser", dprChanges: [] }, segs);
        r.segments.forEach((s, i) => {
          const ft = segs[i].frameTimes;
          expect(s.longFrames).toBe(ft.filter((t) => t > LONG_FRAME_MS).length);
          expect(s.longestFrame).toBe(ft.length ? Math.max(...ft) : 0);
        });
      }),
      { numRuns: 100 },
    );
  });

  it("rejects text that is not a version 1 report", () => {
    expect(() => parseReport("{}")).toThrow();
    expect(() => parseReport('{"version":2,"segments":[],"dprChanges":[]}')).toThrow();
  });
});
