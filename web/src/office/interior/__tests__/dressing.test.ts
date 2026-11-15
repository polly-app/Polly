import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { selectDressing } from "../dressing";
import { layoutFor } from "../layouts";
import { clearHeight } from "../shell";

const levels = fc.constantFrom(0, 1, 2, 7, 25, 26, 27);

describe("selectDressing", () => {
  it("adds nothing in the default theme", () => {
    fc.assert(
      fc.property(levels, fc.integer({ min: 0, max: 9999 }), (level, seed) => {
        expect(selectDressing(layoutFor(level, seed), "default")).toEqual([]);
      }),
    );
  });

  it("puts one pumpkin on every desk and beside every tall plant, and cobwebs in the ceiling corners", () => {
    fc.assert(
      fc.property(levels, fc.integer({ min: 0, max: 9999 }), (level, seed) => {
        const layout = layoutFor(level, seed);
        const props = selectDressing(layout, "halloween");
        const onTop = layout.furniture.filter((p) => p.type === "desk" || p.type === "executiveDesk" || p.type === "receptionDesk");
        const plants = layout.furniture.filter((p) => p.type === "tallPlant");
        expect(props.filter((p) => p.kind === "pumpkin")).toHaveLength(onTop.length + plants.length);
        const webs = props.filter((p) => p.kind === "cobweb");
        // Eight ceiling corners of the curtain wall and the two front corners of the Core.
        expect(webs).toHaveLength(10);
        for (const w of webs) expect(w.y).toBeCloseTo(clearHeight(level));
        // Desk pumpkins sit on the desk top, within its footprint.
        for (const d of onTop) {
          const f = d.footprint!;
          expect(props.some((p) => p.kind === "pumpkin" && p.y === d.height && p.x >= f.x0 && p.x <= f.x1 && p.z >= f.z0 && p.z <= f.z1)).toBe(true);
        }
      }),
      { numRuns: 25 },
    );
  });

  it("is a pure function of the layout and the theme", () => {
    const layout = layoutFor(3, 1000);
    const before = JSON.stringify(layout);
    expect(selectDressing(layout, "halloween")).toEqual(selectDressing(layout, "halloween"));
    expect(JSON.stringify(layout)).toBe(before);
  });
});
