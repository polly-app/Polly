import { describe, expect, it } from "vitest";
import { insideOctagon } from "../../geom";
import { clearHeight } from "../../dimensions";
import { layoutFor } from "../../layouts";
import { CEO_LEVEL, plateFor } from "../../specialFloors";
import { CEO_CLEAR, ceoDecor, decorColliders } from "../ceoDecor";
import { SEASON_MODELS } from "../models";
import { bulbsOf } from "../strands";

const SEASONS = ["halloween", "christmas"] as const;

describe("the CEO office's seasonal decor", () => {
  it("knows the room's real ceiling height", () => {
    expect(CEO_CLEAR).toBeCloseTo(clearHeight(CEO_LEVEL), 1);
  });

  for (const season of SEASONS) {
    const d = ceoDecor(season);
    it(`${season}: every piece is a known model, inside the glass, under the ceiling`, () => {
      const plate = plateFor(CEO_LEVEL);
      for (const p of d.props) {
        expect(SEASON_MODELS[p.model], p.model).toBeDefined();
        expect(insideOctagon(p.x, p.z, 0.05, plate), `${p.model} at ${p.x}, ${p.z}`).toBe(true);
        expect(p.y ?? 0).toBeLessThan(CEO_CLEAR);
      }
      for (const s of d.strands) for (const [x, y, z] of bulbsOf(s)) {
        expect(insideOctagon(x, z, 0, plate)).toBe(true);
        expect(y).toBeLessThanOrEqual(CEO_CLEAR);
      }
    });

    it(`${season}: floor pieces keep the walks clear (lift to desk, and round the furniture)`, () => {
      const layout = layoutFor(CEO_LEVEL, 1000);
      for (const c of decorColliders(d)) {
        // The walk from the lift to the sitting group and the desk.
        if (c.z > -5.0 && c.z < 4.2) expect(Math.abs(c.x) - c.r, `aisle at ${c.x}, ${c.z}`).toBeGreaterThan(1.0);
        // Never on top of a piece of furniture.
        for (const b of layout.walkable.blockers) {
          if (b.kind === "core" || b.glass) continue;
          const nx = Math.max(b.rect.x0, Math.min(c.x, b.rect.x1));
          const nz = Math.max(b.rect.z0, Math.min(c.z, b.rect.z1));
          expect(Math.hypot(c.x - nx, c.z - nz), `collider at ${c.x}, ${c.z} vs blocker ${JSON.stringify(b.rect)}`).toBeGreaterThan(c.r * 0.5);
        }
      }
    });

    it(`${season}: is built once and is the same every time`, () => {
      expect(ceoDecor(season)).toBe(d);
      expect(d.props.length).toBeGreaterThan(30);
    });
  }
});
