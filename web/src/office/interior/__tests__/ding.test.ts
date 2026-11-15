import { afterEach, describe, expect, it } from "vitest";
import { ding, primeDing, resetDing } from "../ding";

// First_Spec task 12.2: ding() never throws, even when audio is blocked or missing.

type G = { AudioContext?: unknown };
const g = globalThis as unknown as G;

afterEach(() => {
  delete g.AudioContext;
  resetDing();
});

describe("ding", () => {
  it("does not throw without an AudioContext", () => {
    resetDing();
    expect(() => ding()).not.toThrow();
    expect(() => primeDing()).not.toThrow();
  });

  it("does not throw when the AudioContext constructor throws", () => {
    g.AudioContext = class {
      constructor() {
        throw new Error("blocked");
      }
    };
    resetDing();
    expect(() => ding()).not.toThrow();
    expect(() => ding()).not.toThrow();
  });

  it("does not throw when resume rejects or the nodes throw", () => {
    g.AudioContext = class {
      state = "suspended";
      currentTime = 0;
      resume() {
        return Promise.reject(new Error("no gesture"));
      }
      createOscillator() {
        throw new Error("no oscillator");
      }
    };
    resetDing();
    expect(() => ding()).not.toThrow();
    expect(() => primeDing()).not.toThrow();
  });
});
