import { describe, expect, it } from "vitest";
import { IDENTITY_FRAME, PATH_TICK } from "../benchmarkPath";
import { BenchmarkRun, type FrameSample, type RunDeps } from "../benchmarkRun";
import type { BenchmarkReport } from "../report";

type Key = { key: string; stopPropagation?(): void; preventDefault?(): void };

function fakes() {
  const listeners = new Set<(e: Key) => void>();
  const ended: { report: BenchmarkReport; partial: boolean }[] = [];
  const state = { active: false, level: 0, riding: false };
  const deps: RunDeps = {
    player: { locked: false, place: null, glide: null },
    input: { suspended: false, reset: () => undefined },
    interior: {
      active: () => state.active,
      level: () => state.level,
      riding: () => state.riding,
      startRide: (l) => {
        if (!state.active || state.riding || l === state.level) return false;
        state.level = l;
        return true;
      },
    },
    keys: {
      addEventListener: (_t, l) => void listeners.add(l),
      removeEventListener: (_t, l) => void listeners.delete(l as (e: Key) => void),
    },
    frame: IDENTITY_FRAME,
    header: () => ({ theme: "default", window: { width: 800, height: 600, dpr: 2 }, displayRate: 120, frameBudget: 8.3, surface: "browser" }),
    onEnd: (report, partial) => void ended.push({ report, partial }),
  };
  const press = (key: string) => [...listeners].forEach((l) => l({ key }));
  return { deps, listeners, ended, state, press };
}

const frame = (ms = 8.33): FrameSample => ({ frameMs: ms, drawCalls: 50, triangles: 1000, textures: 3, textureMemoryBytes: 100, programs: 10 });

describe("BenchmarkRun", () => {
  it("locks the player and suspends input while running", () => {
    const f = fakes();
    new BenchmarkRun(1, [1], f.deps);
    expect(f.deps.player.locked).toBe(true);
    expect(f.deps.input.suspended).toBe(true);
    expect(f.listeners.size).toBe(1);
  });

  it("Escape stops the run, restores both flags and yields a partial report", () => {
    const f = fakes();
    const run = new BenchmarkRun(1, [1, 2], f.deps);
    for (let i = 0; i < 200; i++) run.tick(frame());
    f.press("a");
    expect(run.running).toBe(true);
    f.press("Escape");
    expect(run.running).toBe(false);
    expect(f.deps.player.locked).toBe(false);
    expect(f.deps.input.suspended).toBe(false);
    expect(f.listeners.size).toBe(0);
    expect(f.ended).toHaveLength(1);
    expect(f.ended[0].partial).toBe(true);
    expect(f.ended[0].report.segments.map((s) => s.id)).toEqual(["outdoor"]);
    expect(f.ended[0].report.segments[0].peakDrawCalls).toBe(50);
  });

  it("keeps flags that were already set before the run", () => {
    const f = fakes();
    f.deps.player.locked = true;
    const run = new BenchmarkRun(1, [], f.deps);
    run.stop(true);
    expect(f.deps.player.locked).toBe(true);
    expect(f.deps.input.suspended).toBe(false);
  });

  it("plays every segment and ends with a full report", () => {
    const f = fakes();
    const run = new BenchmarkRun(3, [2], f.deps);
    let ticks = 0;
    while (run.running && ticks < 100000) {
      // The walk-in enters the HQ once the glide is under way.
      if (run.pathTime > 14 && !f.state.active) f.state.active = true;
      run.tick(frame(ticks === 1500 ? 80 : 8.33));
      ticks++;
    }
    expect(run.running).toBe(false);
    expect(f.ended[0].partial).toBe(false);
    const segs = f.ended[0].report.segments;
    expect(segs.map((s) => s.id)).toEqual(["outdoor", "walk-in", "ride-2"]);
    expect(segs[1].longFrames).toBe(1);
    expect(f.state.level).toBe(0);
    expect(run.pathTime).toBeGreaterThan(28 - PATH_TICK);
  });

  it("goes into a department's tower instead of walking through the HQ's doors when asked", () => {
    const f = fakes();
    let entered = 0;
    f.deps.enter = () => {
      entered++;
      f.state.active = true;
    };
    const run = new BenchmarkRun(3, [1, 2], f.deps);
    let ticks = 0;
    while (run.running && ticks < 100000) {
      run.tick(frame());
      ticks++;
    }
    expect(entered).toBe(1);
    expect(f.ended[0].report.segments.map((s) => s.id)).toEqual(["outdoor", "walk-in", "ride-1", "ride-2"]);
    expect(f.state.level).toBe(0);
  });
});
