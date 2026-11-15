import { type BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { TOWER_MARGIN } from "../../explore/constants";
import { insideTowerFootprint, isWalkable } from "../../explore/walkable";
import { LOTS, lotPoint } from "../city";
import { HQ_DOORWAY, HQ_PORCH_OPENINGS, hqPorch } from "../hqEntrance";
import { chamfer, Frame, Mesher, offset, type Values, walls } from "../towerKit";

const hq = LOTS[0];
const half = hq.d / 2;
// An identity frame, so geometry coordinates are tower-local.
const frame = new Frame({ x: 0, z: 0, ry: 0, baseY: 0 } as typeof hq);
const none = (): Values => ({ a: [0, 0] });

const build = (draw: (m: Mesher) => void): BufferGeometry => {
  const m = new Mesher({ a: 2 });
  draw(m);
  return m.geometry();
};

/** x-intervals covered at height `h` by triangles lying in the plane z = `plane`. */
function covered(g: BufferGeometry, plane: number, h: number): [number, number][] {
  const pos = g.getAttribute("position");
  const idx = g.index!;
  const out: [number, number][] = [];
  for (let t = 0; t < idx.count; t += 3) {
    const v = [0, 1, 2].map((k) => idx.getX(t + k)).map((i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]);
    if (!v.every((p) => Math.abs(p[2] - plane) < 1e-4)) continue;
    const xs: number[] = [];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [v[k], v[(k + 1) % 3]];
      if ((a[1] - h) * (b[1] - h) > 0) continue;
      if (a[1] === b[1]) xs.push(a[0], b[0]);
      else xs.push(a[0] + ((b[0] - a[0]) * (h - a[1])) / (b[1] - a[1]));
    }
    if (xs.length) out.push([Math.min(...xs), Math.max(...xs)]);
  }
  return out;
}

/** Width of the uncovered gap that contains x = 0, scanning the covered intervals. */
function gapAtCentre(intervals: [number, number][]): number {
  let lo = -Infinity;
  let hi = Infinity;
  for (const [a, b] of intervals) {
    if (b <= 1e-6) lo = Math.max(lo, b);
    else if (a >= -1e-6) hi = Math.min(hi, a);
    else return 0; // something covers x = 0
  }
  return hi - lo;
}

describe("HQ entrance geometry", () => {
  const tier0 = chamfer(hq.w, hq.d, 7);
  const facade = build((m) => walls(m, frame, tier0, 0, 110, false, 1.8, none, false, [HQ_DOORWAY]));
  const base = build((m) => walls(m, frame, offset(tier0, 0.1), 0, 0.55, false, 1e6, none, false, [HQ_DOORWAY]));
  const porch = build((m) => walls(m, frame, hqPorch(half), 0, 3.4, false, 1.6, none, false, HQ_PORCH_OPENINGS));

  it("leaves a 4.0 m clear gap in the facade, the base course and the porch front", () => {
    for (const h of [0.3, 1.3, 2.4, 3.3]) {
      expect(gapAtCentre(covered(facade, half, h))).toBeCloseTo(4, 3);
      expect(gapAtCentre(covered(porch, half + 2.3, h))).toBeCloseTo(4, 3);
    }
    expect(gapAtCentre(covered(base, half + 0.1, 0.3))).toBeCloseTo(4, 3);
  });

  it("puts a header over the facade doorway but no wall in the doorway below 3.4 m", () => {
    expect(covered(facade, half, 3.3).filter(([a, b]) => a < 0 && b > 0)).toHaveLength(0);
    // The header spans the doorway: its two triangles together cover x from -2 to 2.
    const header = covered(facade, half, 3.5).filter(([a, b]) => a > -2 - 1e-4 && b < 2 + 1e-4);
    expect(Math.min(...header.map(([a]) => a))).toBeCloseTo(-2, 4);
    expect(Math.max(...header.map(([, b]) => b))).toBeCloseTo(2, 4);
  });

  it("has no wall across the back of the porch", () => {
    expect(covered(porch, half, 1.3)).toHaveLength(0);
  });

  it("keeps the clear gap along the whole corridor from z = 16 to z = 20.3", () => {
    // Nothing but the three planes above crosses the corridor between x = -2 and x = 2.
    const planes = [
      [facade, half],
      [base, half + 0.1],
      [porch, half],
      [porch, half + 2.3],
    ] as const;
    for (let z = 16; z <= 20.3; z += 0.1) {
      for (const [g, plane] of planes) {
        if (Math.abs(z - plane) > 0.05) continue;
        expect(gapAtCentre(covered(g, plane, 1.3))).toBeGreaterThanOrEqual(4 - 1e-3);
      }
    }
  });
});

describe("outdoor walkability around the HQ", () => {
  const at = (lx: number, lz: number): [number, number] => lotPoint(hq, lx, lz);

  it("treats z = 17 as inside the tower footprint and z = 19 as outside", () => {
    expect(insideTowerFootprint(...at(0, 17), TOWER_MARGIN)).toBe(true);
    expect(insideTowerFootprint(...at(0, 19), TOWER_MARGIN)).toBe(false);
  });

  it("rejects the footprint and accepts the porch front", () => {
    expect(isWalkable(...at(0, 10))).toBe(false);
    expect(isWalkable(...at(10, 16))).toBe(false);
    expect(isWalkable(...at(0, 19))).toBe(true);
  });
});
