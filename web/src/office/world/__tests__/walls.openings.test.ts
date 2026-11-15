// Feature: hq-interior-lobby-lift-floors, Property 32: The wall builder is unchanged without openings
import fc from "fast-check";
import { type BufferGeometry, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { Lot } from "../city";
import { edgeNormal, Frame, Mesher, type Pt, type Values, walls } from "../towerKit";

/** The implementation of `walls` as it was before `openings` existed (copied verbatim). */
function referenceWalls(
  m: Mesher,
  f: Frame,
  poly: Pt[],
  y0: number,
  y1: number,
  smooth: boolean,
  panelW: number,
  values: (u: number, y: number) => Values,
  inward = false,
) {
  const centroid = (p: Pt[]): Pt => {
    let x = 0;
    let z = 0;
    for (const q of p) {
      x += q[0];
      z += q[1];
    }
    return [x / p.length, z / p.length];
  };
  const n = poly.length;
  const lens = poly.map((p, i) => Math.hypot(poly[(i + 1) % n][0] - p[0], poly[(i + 1) % n][1] - p[1]));
  const perimeter = lens.reduce((s, l) => s + l, 0);
  const roundScale = Math.max(1, Math.round(perimeter / panelW)) / perimeter;
  const c = centroid(poly);
  const sign = inward ? -1 : 1;
  const n0 = edgeNormal(poly, 0);
  const forward = ((poly[1][0] - poly[0][0]) * n0[1] - (poly[1][1] - poly[0][1]) * n0[0]) * sign >= 0;
  let run = 0;
  const facing = new Vector3();
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const len = lens[i];
    const en = edgeNormal(poly, i);
    f.dir(en[0] * sign, 0, en[1] * sign, facing);
    let ua: number;
    let ub: number;
    if (smooth) {
      ua = (forward ? run : perimeter - run) * roundScale;
      ub = (forward ? run + len : perimeter - run - len) * roundScale;
    } else {
      const panels = Math.max(1, Math.round(len / panelW));
      ua = forward ? 0 : panels;
      ub = forward ? panels : 0;
    }
    run += len;
    const na = smooth ? f.dir((a[0] - c[0]) * sign, 0, (a[1] - c[1]) * sign) : facing;
    const nb = smooth ? f.dir((b[0] - c[0]) * sign, 0, (b[1] - c[1]) * sign) : facing;
    const v00 = m.vert(f.point(a[0], y0, a[1]), na, values(ua, y0));
    const v10 = m.vert(f.point(b[0], y0, b[1]), nb, values(ub, y0));
    const v11 = m.vert(f.point(b[0], y1, b[1]), nb, values(ub, y1));
    const v01 = m.vert(f.point(a[0], y1, a[1]), na, values(ua, y1));
    m.tri(v00, v10, v11, facing);
    m.tri(v00, v11, v01, facing);
  }
}

const frame = new Frame({ x: 3, z: -5, ry: 1.2, baseY: 4 } as Lot);
const values = (u: number, y: number): Values => ({ a: [u, y] });

const polygon = fc
  .record({
    sides: fc.integer({ min: 3, max: 10 }),
    radius: fc.double({ min: 2, max: 30, noNaN: true }),
    spin: fc.double({ min: 0, max: Math.PI, noNaN: true }),
  })
  .map(({ sides, radius, spin }) =>
    Array.from({ length: sides }, (_, i) => {
      const t = spin + (i / sides) * Math.PI * 2;
      return [Math.cos(t) * radius, Math.sin(t) * radius] as Pt;
    }),
  );

const build = (draw: (m: Mesher) => void): BufferGeometry => {
  const m = new Mesher({ a: 2 });
  draw(m);
  return m.geometry();
};

const arrays = (g: BufferGeometry) => ({
  position: Array.from(g.getAttribute("position").array),
  normal: Array.from(g.getAttribute("normal").array),
  a: Array.from(g.getAttribute("a").array),
  index: Array.from(g.index?.array ?? []),
});

const params = fc.record({
  poly: polygon,
  y0: fc.double({ min: 0, max: 5, noNaN: true }),
  height: fc.double({ min: 0.5, max: 40, noNaN: true }),
  panelW: fc.double({ min: 1, max: 3, noNaN: true }),
  smooth: fc.boolean(),
  inward: fc.boolean(),
});

describe("Property 32: walls(...) without openings", () => {
  it("writes the same vertices, normals, attributes and indices as the original", () => {
    fc.assert(
      fc.property(params, ({ poly, y0, height, panelW, smooth, inward }) => {
        const y1 = y0 + height;
        const ref = build((m) => referenceWalls(m, frame, poly, y0, y1, smooth, panelW, values, inward));
        const none = build((m) => walls(m, frame, poly, y0, y1, smooth, panelW, values, inward));
        const empty = build((m) => walls(m, frame, poly, y0, y1, smooth, panelW, values, inward, []));
        expect(arrays(none)).toEqual(arrays(ref));
        expect(arrays(empty)).toEqual(arrays(ref));
      }),
      { numRuns: 100 },
    );
  });

  it("equals the original with the edge removed when the opening covers the whole edge", () => {
    fc.assert(
      fc.property(
        params,
        fc.nat(),
        fc.double({ min: 0, max: 5, noNaN: true }),
        ({ poly, y0, height, panelW, smooth, inward }, pick, extra) => {
          const y1 = y0 + height;
          const edge = pick % poly.length;
          const [a, b] = [poly[edge], poly[(edge + 1) % poly.length]];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const ref = arrays(build((m) => referenceWalls(m, frame, poly, y0, y1, smooth, panelW, values, inward)));
          const cut = arrays(
            build((m) => walls(m, frame, poly, y0, y1, smooth, panelW, values, inward, [{ edge, center: 0.5, width: len + extra, top: y1 }])),
          );
          // Each edge writes 4 vertices and 6 indices, in edge order.
          const vertsOf = (arr: number[], size: number) => arr.filter((_, k) => Math.floor(k / size / 4) !== edge);
          const index = ref.index.slice(0, edge * 6).concat(ref.index.slice(edge * 6 + 6).map((k) => k - 4));
          expect(cut.position).toEqual(vertsOf(ref.position, 3));
          expect(cut.normal).toEqual(vertsOf(ref.normal, 3));
          expect(cut.a).toEqual(vertsOf(ref.a, 2));
          expect(cut.index).toEqual(index);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("walls(...) with a partial opening", () => {
  it("leaves a 4 m gap in the +z face of a square, with a header above it", () => {
    const poly: Pt[] = [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
    ];
    const g = build((m) => walls(m, frame, poly, 0, 8, false, 1.8, values, false, [{ edge: 2, center: 0.5, width: 4, top: 3.4 }]));
    // 3 intact edges (4 vertices each) plus left, right and header pieces.
    expect(g.getAttribute("position").count).toBe(3 * 4 + 3 * 4);
    // Header spans y 3.4 to 8 over the gap only.
    const pos = g.getAttribute("position");
    const ys = Array.from({ length: pos.count }, (_, i) => pos.getY(i) - 4);
    expect(Math.max(...ys)).toBeCloseTo(8, 4);
    // Float32 positions: the header's lower edge has 2 vertices at y = 3.4.
    expect(ys.filter((y) => Math.abs(y - 3.4) < 1e-4)).toHaveLength(2);
  });
});
