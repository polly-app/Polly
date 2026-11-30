import { describe, expect, it } from "vitest";
import { aabbOverlap, distanceToBox, levelAt, nameMatcher, ndcOf, shortPath, yawBoxExtent } from "../devMath";

describe("nameMatcher", () => {
  it("matches a substring in any case, or a /regex/flags", () => {
    expect(nameMatcher("Desk")("office_desk_01")).toBe(true);
    expect(nameMatcher("desk")("chair")).toBe(false);
    expect(nameMatcher("/^art_\\d/")("art_1_sea")).toBe(true);
    expect(nameMatcher("/^art_\\d/")("my_art_1")).toBe(false);
    expect(nameMatcher("/LAMP/i")("brass_lamp")).toBe(true);
  });

  it("says why a regex is bad", () => {
    expect(() => nameMatcher("/(/")).toThrow(/not a valid regex/);
  });
});

describe("shortPath", () => {
  it("skips unnamed links and keeps the last names", () => {
    expect(shortPath(["hq-interior", "", "desk", "leg"])).toBe("hq-interior/desk/leg");
    expect(shortPath(["a", "b", "c", "d", "e", "f"], 3)).toBe("…/d/e/f");
    expect(shortPath(["", ""])).toBe("");
  });
});

describe("levelAt", () => {
  const floors: Array<[number, number]> = [
    [0, 0.02],
    [1, 6.5],
    [2, 10.4],
  ];
  it("takes the highest floor at or below a height, with 5 cm of slack", () => {
    expect(levelAt(0.5, floors)).toBe(0);
    expect(levelAt(6.47, floors)).toBe(1);
    expect(levelAt(12, floors)).toBe(2);
    expect(levelAt(-1, floors)).toBeNull();
  });
});

describe("boxes and points", () => {
  it("maps CSS pixels to NDC with y up", () => {
    const r = { left: 0, top: 0, width: 200, height: 100 };
    expect(ndcOf(100, 50, r)).toEqual([0, 0]);
    expect(ndcOf(0, 0, r)).toEqual([-1, 1]);
    expect(ndcOf(200, 100, r)).toEqual([1, -1]);
  });

  it("widens a turned box's world extent", () => {
    expect(yawBoxExtent(2, 1, 0)).toEqual([2, 1]);
    const [ex, ez] = yawBoxExtent(2, 1, Math.PI / 2);
    expect(ex).toBeCloseTo(1);
    expect(ez).toBeCloseTo(2);
  });

  it("tests overlap and distance, on the ground plane when y is null", () => {
    const a = { min: [0, 0, 0] as [number, number, number], max: [1, 1, 1] as [number, number, number] };
    expect(aabbOverlap(a, { min: [1, 0, 1], max: [2, 1, 2] })).toBe(true);
    expect(aabbOverlap(a, { min: [1.1, 0, 0], max: [2, 1, 1] })).toBe(false);
    expect(distanceToBox(0.5, 0.5, 0.5, a)).toBe(0);
    expect(distanceToBox(4, null, 0.5, a)).toBe(3);
    expect(distanceToBox(1, 5, 1, a)).toBe(4);
    expect(distanceToBox(1, null, 1, a)).toBe(0);
  });
});
