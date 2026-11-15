import { afterEach, describe, expect, it } from "vitest";
import { type FlagStorage, isPerfChord, PERF_KEY, perfEnabled, resetPerfSession, togglePerf } from "../enabled";

function memory(): FlagStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const broken: FlagStorage = {
  getItem: () => {
    throw new Error("denied");
  },
  setItem: () => {
    throw new Error("denied");
  },
  removeItem: () => {
    throw new Error("denied");
  },
};

afterEach(() => resetPerfSession());

describe("perfEnabled", () => {
  it("is off by default", () => {
    expect(perfEnabled("", memory())).toBe(false);
    expect(perfEnabled("", null)).toBe(false);
  });
  it("is on with ?perf, with or without a value", () => {
    expect(perfEnabled("?perf", memory())).toBe(true);
    expect(perfEnabled("?a=1&perf=1", memory())).toBe(true);
    expect(perfEnabled("?performance", memory())).toBe(false);
  });
  it("is on with the stored flag", () => {
    const s = memory();
    s.setItem(PERF_KEY, "1");
    expect(perfEnabled("", s)).toBe(true);
  });
  it("the toggle flips the stored flag", () => {
    const s = memory();
    expect(togglePerf(s)).toBe(true);
    expect(s.data.get(PERF_KEY)).toBe("1");
    expect(perfEnabled("", s)).toBe(true);
    expect(togglePerf(s)).toBe(false);
    expect(s.data.has(PERF_KEY)).toBe(false);
    expect(perfEnabled("", s)).toBe(false);
  });
  it("without working storage the toggle lasts for the session", () => {
    expect(perfEnabled("", broken)).toBe(false);
    expect(togglePerf(broken)).toBe(true);
    expect(perfEnabled("", broken)).toBe(true);
    expect(togglePerf(null)).toBe(false);
    expect(perfEnabled("", null)).toBe(false);
  });
});

describe("isPerfChord", () => {
  const chord = { code: "KeyP", ctrlKey: true, altKey: true, metaKey: true, shiftKey: false };
  it("matches Control-Option-Command-P only", () => {
    expect(isPerfChord(chord)).toBe(true);
    expect(isPerfChord({ ...chord, ctrlKey: false })).toBe(false);
    expect(isPerfChord({ ...chord, altKey: false })).toBe(false);
    expect(isPerfChord({ ...chord, metaKey: false })).toBe(false);
    expect(isPerfChord({ ...chord, shiftKey: true })).toBe(false);
    expect(isPerfChord({ ...chord, code: "KeyO" })).toBe(false);
  });
});
