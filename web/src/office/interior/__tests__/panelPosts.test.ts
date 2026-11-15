import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { WALL_INSET } from "../dimensions";
import { panelPosts, wallLineCorners } from "../panelPosts";
import { PLATES } from "../specialFloors";

// Feature: hq-ceo-office-dollhouse-amenity, Property 25: Shell posts line up with the panels, and the Big_Window has none

const plateIndex = fc.constantFrom(0, 1, 2);
type Pt = readonly [number, number];

/** Where a point lies on the closed segment a-b: its parameter in [0, 1], or null when it is off the line. */
function along(p: Pt, a: Pt, b: Pt): number | null {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2;
  const off = Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]);
  return off < 1e-9 && t > -1e-9 && t < 1 + 1e-9 ? t : null;
}

/** The wall line built independently of the module: the glass octagon inset by WALL_INSET. */
function wallLine(i: number): Pt[] {
  const p = PLATES[i];
  const half = p.half - WALL_INSET;
  // Where a diagonal meets a straight face, on the inset line.
  const c = p.diag - WALL_INSET * Math.SQRT2 - half;
  return [[-c, -half], [c, -half], [half, -c], [half, c], [c, half], [-c, half], [-half, c], [-half, -c]];
}

/** Expected panels per edge, from the glass-line edge lengths (the exterior mullion spacing). */
function expectedPanels(i: number): number[] {
  const p = PLATES[i];
  const straight = 2 * (p.diag - p.half);
  const diagonal = Math.hypot(p.chamfer, p.chamfer);
  return Array.from({ length: 8 }, (_, k) => Math.max(1, Math.round((k % 2 === 0 ? straight : diagonal) / 1.8)));
}

describe("panelPosts", () => {
  it("puts one post per panel boundary of each edge, all on the wall line", () => {
    fc.assert(
      fc.property(plateIndex, (i) => {
        const posts = panelPosts(PLATES[i]);
        const line = wallLine(i);
        const counts = new Array<number>(8).fill(0);
        for (const post of posts) {
          let found = -1;
          for (let k = 0; k < 8; k++) {
            const t = along(post, line[k], line[(k + 1) % 8]);
            if (t !== null && t < 1 - 1e-9) found = k; // an end corner belongs to the next edge
          }
          expect(found).toBeGreaterThanOrEqual(0);
          counts[found]++;
        }
        expect(counts).toEqual(expectedPanels(i));
        expect(posts).toHaveLength(counts.reduce((a, b) => a + b, 0));
      }),
      { numRuns: 100 },
    );
  });

  it("matches the panel counts of the design (11/5, 9/4 and 7/3 per edge)", () => {
    expect(expectedPanels(0)).toEqual([11, 5, 11, 5, 11, 5, 11, 5]);
    expect(expectedPanels(1)).toEqual([9, 4, 9, 4, 9, 4, 9, 4]);
    expect(expectedPanels(2)).toEqual([7, 3, 7, 3, 7, 3, 7, 3]);
  });

  it("agrees with its own wall line corners and is deterministic", () => {
    fc.assert(
      fc.property(plateIndex, (i) => {
        const a = wallLine(i);
        const b = wallLineCorners(PLATES[i]);
        for (let k = 0; k < 8; k++) {
          expect(b[k][0]).toBeCloseTo(a[k][0], 9);
          expect(b[k][1]).toBeCloseTo(a[k][1], 9);
        }
        expect(panelPosts(PLATES[i])).toEqual(panelPosts(PLATES[i]));
        // No post is listed twice.
        const keys = new Set(panelPosts(PLATES[i]).map(([x, z]) => `${x.toFixed(6)},${z.toFixed(6)}`));
        expect(keys.size).toBe(panelPosts(PLATES[i]).length);
      }),
      { numRuns: 100 },
    );
  });

  it("keeps only the two end posts of the back edge when the whole span is skipped", () => {
    fc.assert(
      fc.property(plateIndex, (i) => {
        const plate = PLATES[i];
        const [a, b] = wallLineCorners(plate);
        const posts = panelPosts(plate, { skipSpan: { edge: "back", x0: a[0], x1: b[0] } });
        const onBack = posts.filter(([, z]) => Math.abs(z - a[1]) < 1e-9);
        // The left end post, plus the right end corner which is the start of the next edge but
        // lies on the back line too.
        const xs = onBack.map(([x]) => x).sort((p, q) => p - q);
        expect(xs).toHaveLength(2);
        expect(xs[0]).toBeCloseTo(a[0], 9);
        expect(xs[1]).toBeCloseTo(b[0], 9);
        expect(posts.filter(([x, z]) => Math.abs(z - a[1]) < 1e-9 && x > a[0] + 1e-9 && x < b[0] - 1e-9)).toHaveLength(0);
        expect(posts).toHaveLength(panelPosts(plate).length - (expectedPanels(i)[0] - 1));
      }),
      { numRuns: 100 },
    );
  });

  it("has at least 6.0 m between the end posts of the Plate_2 back edge", () => {
    const [a, b] = wallLineCorners(PLATES[2]);
    expect(b[0] - a[0]).toBeGreaterThanOrEqual(6.0);
  });

  it("removes only the posts strictly inside any skipped span", () => {
    fc.assert(
      fc.property(plateIndex, fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (i, u, v) => {
        const plate = PLATES[i];
        const [a, b] = wallLineCorners(plate);
        const x0 = a[0] + (b[0] - a[0]) * Math.min(u, v);
        const x1 = a[0] + (b[0] - a[0]) * Math.max(u, v);
        const all = panelPosts(plate);
        const kept = panelPosts(plate, { skipSpan: { edge: "back", x0, x1 } });
        const inside = (x: number, z: number) => Math.abs(z - a[1]) < 1e-9 && x > x0 + 1e-9 && x < x1 - 1e-9;
        expect(kept.filter(([x, z]) => inside(x, z))).toHaveLength(0);
        expect(kept).toHaveLength(all.filter(([x, z]) => !inside(x, z)).length);
      }),
      { numRuns: 100 },
    );
  });
});
