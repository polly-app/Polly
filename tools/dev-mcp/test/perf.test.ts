// Budget checks and report comparison (spec dev-mcp task 5.2). No Chrome.

import { describe, expect, it } from "vitest";
import { BUDGETS, check, checkSample, frameBudgetFor, type PerfSample } from "../src/perf/budgets.ts";
import { compareMetrics, compareTable, metricsOfBenchmark, metricsOfSample } from "../src/perf/compare.ts";
import { personPoint } from "../src/page/steps.ts";

const sample = (over: Partial<PerfSample> = {}): PerfSample => ({
  seconds: 5,
  frames: 300,
  fps: 60,
  frameMs: { median: 16.7, p95: 16.5, max: 20 },
  longFrames: 0,
  displayRate: 60,
  frameBudget: 16.6,
  drawCalls: { median: 140, p95: 150, max: 180 },
  triangles: { median: 1_400_000, max: 1_600_000 },
  textures: 800,
  textureMemoryMB: 850,
  programs: 40,
  dpr: 2,
  size: { width: 1440, height: 813 },
  ...over,
});

describe("budgets", () => {
  it("snaps the frame budget by display rate as perf/frameStats.ts does", () => {
    expect(frameBudgetFor(120)).toBe(8.3);
    expect(frameBudgetFor(90)).toBe(8.3);
    expect(frameBudgetFor(89.9)).toBe(16.6);
    expect(frameBudgetFor(60)).toBe(16.6);
  });

  it("is within at the budget and over only above it; no budget is n/a", () => {
    expect(check(150, 150).verdict).toBe("within");
    expect(check(151, 150).verdict).toBe("over");
    expect(check(5, null).verdict).toBe("n/a");
  });

  it("judges outdoors and indoors against their own numbers", () => {
    const s = sample({ drawCalls: { median: 180, p95: 190, max: 200 }, triangles: { median: 2_000_000, max: 2_100_000 } });
    const out = checkSample(s, "outdoors", 40);
    expect(out.drawCalls).toMatchObject({ value: 180, budget: BUDGETS.outdoors.drawCalls, verdict: "over" });
    expect(out.triangles.verdict).toBe("over");
    const ind = checkSample(s, "indoors", 40);
    expect(ind.drawCalls).toMatchObject({ budget: 200, verdict: "within" });
    expect(ind.triangles).toMatchObject({ budget: 2_800_000, verdict: "within" });
    expect(ind.over).toEqual([]);
  });

  it("counts new programs, long frames and the frame P95 at 120 Hz", () => {
    const c = checkSample(sample({ programs: 43, longFrames: 2, displayRate: 120, frameMs: { median: 8.3, p95: 9.1, max: 70 } }), "outdoors", 40);
    expect(c.newPrograms).toMatchObject({ value: 3, budget: 0, verdict: "over" });
    expect(c.longFrames.verdict).toBe("over");
    expect(c.frameP95Ms).toMatchObject({ value: 9.1, budget: 8.3, verdict: "over" });
    expect(c.textureMemoryMB.verdict).toBe("n/a");
    expect(c.over).toEqual(["frameP95Ms", "longFrames", "newPrograms"]);
  });
});

describe("compare", () => {
  it("lines two reports up with b - a and the percent", () => {
    const a = metricsOfSample(sample(), checkSample(sample(), "outdoors", 40));
    const s2 = sample({ drawCalls: { median: 210, p95: 220, max: 230 } });
    const b = metricsOfSample(s2, checkSample(s2, "indoors", 40));
    const rows = compareMetrics(a, b);
    expect(rows.find((r) => r.metric === "drawCalls.median")).toEqual({ metric: "drawCalls.median", a: 140, b: 210, delta: 70, pct: 50 });
    expect(rows.find((r) => r.metric === "longFrames")).toEqual({ metric: "longFrames", a: 0, b: 0, delta: 0, pct: null });
  });

  it("keeps metrics only one side has, with no delta", () => {
    const rows = compareMetrics({ x: 1 }, { x: 2, y: 3 });
    expect(rows).toEqual([
      { metric: "x", a: 1, b: 2, delta: 1, pct: 100 },
      { metric: "y", a: null, b: 3, delta: null, pct: null },
    ]);
    const table = compareTable(rows, { a: "out", b: "in" });
    expect(table.split("\n")[0]).toBe("| metric | out | in | delta | % |");
    expect(table).toContain("| x | 1 | 2 | +1 | +100% |");
    expect(table).toContain("| y | - | 3 | - | - |");
  });

  it("flattens a benchmark report's segments", () => {
    const m = metricsOfBenchmark({ segments: [{ id: "outdoor", kind: "outdoor", frameP95: 12.5, peakDrawCalls: 94 }, { id: "ride-1", peakTriangles: 2.8e6 }] });
    expect(m).toEqual({ "outdoor.frameP95": 12.5, "outdoor.peakDrawCalls": 94, "ride-1.peakTriangles": 2.8e6 });
    expect(metricsOfBenchmark(null)).toEqual({});
  });
});

describe("look at person:<id>", () => {
  const people = [
    { id: "theo", name: "Theo", kind: "agent", x: 1, z: 2, floor: 1 },
    { id: "p-9", name: "Ana", kind: "peer", x: -3, z: 4, floor: null },
  ];
  it("finds by id, then by name", () => {
    expect(personPoint("person:theo", people)).toMatchObject({ x: 1, z: 2 });
    expect(personPoint("person:ana", people).person.id).toBe("p-9");
  });
  it("says who is there when the id is unknown, and refuses other strings", () => {
    expect(() => personPoint("person:zed", people)).toThrow(/no person "zed".*theo, p-9/);
    expect(() => personPoint("plaza", people)).toThrow(/person:<id>/);
  });
});
