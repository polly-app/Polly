import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildInstanceGroups } from "../furnitureKit";
import { ARRIVAL_AISLE, DESKS_PER_FLOOR, layoutFloor, moduleAssignment, floorRng, validateOfficeLayout } from "../layout";
import { layoutFor } from "../layouts";
import { coreBlockers, clearHeight } from "../shell";
import { liftFrame } from "../liftFrame";
import { isWalkableIn } from "../interiorWalkable";
import { rectsOverlap } from "../geom";

const seeds = fc.integer({ min: 0, max: 9999 });
const levels = fc.integer({ min: 1, max: 25 });

describe("layoutFloor", () => {
  it("is deterministic, down to the instance matrices", () => {
    fc.assert(
      fc.property(seeds, levels, (seed, level) => {
        const a = layoutFloor(seed, level);
        const b = layoutFloor(seed, level);
        expect(a).toEqual(b);
        expect(buildInstanceGroups(a)).toEqual(buildInstanceGroups(b));
      }),
      { numRuns: 10 },
    );
  });

  it("throws RangeError for levels outside 1 to 25 and bad seeds", () => {
    for (const level of [0, 26, -1, 1.5, NaN]) expect(() => layoutFloor(1, level)).toThrow(RangeError);
    for (const seed of [2.5, NaN, Infinity]) expect(() => layoutFloor(seed, 1)).toThrow(RangeError);
  });

  it("keeps the shell fixed: the same Core, lift lobby and cells on every floor", () => {
    fc.assert(
      fc.property(seeds, levels, (seed, level) => {
        const l = layoutFloor(seed, level);
        expect(l.walkable.blockers.filter((b) => b.kind === "core")).toEqual(coreBlockers(liftFrame(level), clearHeight(level)));
        expect(l.liftLobby).toEqual(layoutFor(0, 0).liftLobby);
        expect(l.zones.map((z) => z.cell)).toEqual(layoutFor(0, 0).zones.map((z) => z.cell));
        // The arrival lounge is in front of the lift on the back edge; the Commons in the centre.
        expect(l.zones.find((z) => z.cell === "c10")!.type).toBe("arrival");
        expect(l.zones.find((z) => z.cell === "c11")!.type).toBe("commons");
      }),
      { numRuns: 15 },
    );
  });

  it("passes every rule: one kitchen, a meeting room, three pods, 12 to 18 reachable desks, a clear aisle", () => {
    fc.assert(
      fc.property(seeds, levels, (seed, level) => {
        const l = layoutFloor(seed, level);
        expect(validateOfficeLayout(l)).toEqual([]);
        for (const p of l.furniture) if (p.footprint) expect(rectsOverlap(p.footprint, ARRIVAL_AISLE)).toBe(false);
      }),
      { numRuns: 30 },
    );
  });

  it("numbers desks L{level}-D{nn} from 1, each facing the way its desk is turned", () => {
    fc.assert(
      fc.property(seeds, levels, (seed, level) => {
        const l = layoutFloor(seed, level);
        l.desks.forEach((d, i) => {
          expect(d.ordinal).toBe(i + 1);
          expect(d.id).toBe(`L${level}-D${String(i + 1).padStart(2, "0")}`);
          expect(d.facing).toBeCloseTo((d.rot * Math.PI) / 2);
          // The seat is 0.82 m behind the desk centre, against the facing direction.
          expect(d.seat[0]).toBeCloseTo(d.x - Math.sin(d.facing) * 0.82);
          expect(d.seat[1]).toBeCloseTo(d.z - Math.cos(d.facing) * 0.82);
          expect(isWalkableIn(l, d.approach[0], d.approach[1])).toBe(true);
        });
      }),
      { numRuns: 15 },
    );
  });

  it("gives every spot a walkable approach point", () => {
    fc.assert(
      fc.property(seeds, levels, (seed, level) => {
        const l = layoutFloor(seed, level);
        expect(l.spots!.length).toBeGreaterThan(10);
        for (const s of l.spots!) expect(isWalkableIn(l, s.approach[0], s.approach[1])).toBe(true);
      }),
      { numRuns: 15 },
    );
  });

  it("varies with the seed: floors of one building do not all look alike", () => {
    const plans = new Set<string>();
    for (let level = 1; level <= 12; level++) plans.add(JSON.stringify(moduleAssignment(floorRng(1000 + level, level))));
    expect(plans.size).toBeGreaterThanOrEqual(10);
  });

  it("seats eight on every floor, with a talk nook by each pod", () => {
    for (let level = 1; level <= 25; level++) {
      const layout = layoutFloor(1000 + level, level);
      expect(layout.desks).toHaveLength(DESKS_PER_FLOOR);
      expect(layout.nooks).toHaveLength(2);
      for (const nook of layout.nooks!) {
        const [a, b] = nook.seats;
        // Face to face: each faces the other, a little over two metres apart.
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.8);
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(2.8);
        expect(Math.sin(a.yaw) * (b.x - a.x) + Math.cos(a.yaw) * (b.z - a.z)).toBeGreaterThan(1.8);
        expect(Math.sin(b.yaw) * (a.x - b.x) + Math.cos(b.yaw) * (a.z - b.z)).toBeGreaterThan(1.8);
        // Next to a pod: the nook's cell holds four desks.
        expect(layout.desks.filter((d) => d.cell === nook.cell)).toHaveLength(4);
      }
    }
  });

  it("is what layoutFor gives for an office level: layoutFloor(seed + level, level)", () => {
    for (const [level, seed] of [[1, 1000], [3, 7], [25, 9999]]) expect(layoutFor(level, seed)).toEqual(layoutFloor(seed + level, level));
  });
});
