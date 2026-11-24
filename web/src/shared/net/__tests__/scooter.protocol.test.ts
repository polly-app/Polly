import { describe, expect, it } from "vitest";
import { cleanState } from "../index";
import { sample, createTrack, push } from "../../../office/multiplayer/interp";

const base = { p: [1, 2, 3], yaw: 0.5, anim: "idle", spd: 0, air: 0, sp: { k: "island" }, seq: 1 };

describe("a person's scooter in their state", () => {
  it("keeps a well-formed scooter and their place on it, rounded and clamped", () => {
    const s = cleanState({ ...base, sc: [10.004, 4.2, -3, 7, 0.1, 2, -0.3, 1, -0.5, 3], rd: [2, 0.5, -4] });
    expect(s?.sc).toEqual([10, 4.2, -3, expect.closeTo(7 - 2 * Math.PI, 2), 0.1, 1, -0.3, 1, -0.5, 1]);
    expect(s?.rd).toEqual([2, 0.5, -1]);
  });

  it("drops a malformed scooter, and a place on it without a scooter", () => {
    expect(cleanState({ ...base, sc: [1, 2, 3] })?.sc).toBeUndefined();
    expect(cleanState({ ...base, sc: [1, 2, 3, 4, 5, 6, 7, 8, 9, "x"] })?.sc).toBeUndefined();
    expect(cleanState({ ...base, rd: [2, 0.5, 1] })?.rd).toBeUndefined();
    expect(cleanState({ ...base, sc: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0], rd: [7, 0.5, 1] })?.rd).toBeUndefined();
  });

  it("still accepts a state without one (older clients)", () => {
    const s = cleanState(base);
    expect(s).not.toBeNull();
    expect(s?.sc).toBeUndefined();
  });

  it("is drawn between two states, the heading the short way round", () => {
    const t = createTrack();
    const a = cleanState({ ...base, sc: [0, 0, 0, 3.1, 0, 0, 0, 0, 0, 0], rd: [1, 0.2, 1] })!;
    const b = cleanState({ ...base, seq: 2, sc: [2, 0, 0, -3.1, 0, 0, 0, 0, 0, 0], rd: [1, 0.6, 1] })!;
    push(t, 0, a);
    push(t, 100, b);
    const v = sample(t, 50)!;
    expect(v.sc![0]).toBeCloseTo(1, 5);
    expect(Math.abs(v.sc![3])).toBeGreaterThan(3.1);
    expect(v.rd![1]).toBeCloseTo(0.4, 5);
  });
});
