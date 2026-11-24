import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { place } from "../furniture";
import { layoutFor, validateLayout } from "../layouts";
import { specialLayout, validateSpecialLayout } from "../specialLayout";
import { liftFrame } from "../liftFrame";
import type { FloorLayout, Rect } from "../types";

// Feature: hq-ceo-office-dollhouse-amenity, Property 6: Special layouts are valid, and the validator catches faults

const clone = (l: FloorLayout): FloorLayout => structuredClone(l);

/** Index of the furniture blocker that mirrors the placement at `i` (placements without a footprint have none). */
function blockerIndex(l: FloorLayout, i: number): number {
  const rank = l.furniture.slice(0, i).filter((p) => p.footprint).length;
  let seen = -1;
  return l.walkable.blockers.findIndex((b) => b.kind === "furniture" && ++seen === rank);
}

/** Sets the footprint of placement `i` and of its blocker, so only the geometry is at fault. */
function setFootprint(l: FloorLayout, i: number, r: Rect): void {
  l.furniture[i].footprint = { ...r };
  l.walkable.blockers[blockerIndex(l, i)].rect = { ...r };
}

/** Index of the first placement of a type that has a footprint. */
const firstOf = (l: FloorLayout, type: string): number => l.furniture.findIndex((p) => p.type === type && p.footprint);

function addFurniture(l: FloorLayout, type: "plant" | "chair", x: number, z: number): void {
  const p = place(type, x, z, 0, "common");
  l.furniture.push(p);
  l.walkable.blockers.push({ rect: { ...(p.footprint as Rect) }, height: p.height, kind: "furniture" });
}

type Fault = { name: string; levels: number[]; apply: (l: FloorLayout) => void; message: RegExp };

const FAULTS: Fault[] = [
  {
    name: "a footprint moved into the Core",
    levels: [26, 27],
    apply: (l) => {
      const z = liftFrame(l.level).core.z0 + 1;
      setFootprint(l, firstOf(l, "tallPlant"), { x0: 2.75, z0: z - 0.25, x1: 3.25, z1: z + 0.25 });
    },
    message: /overlaps the Core/,
  },
  {
    name: "a footprint moved outside the octagon",
    levels: [26, 27],
    apply: (l) => setFootprint(l, firstOf(l, "tallPlant"), { x0: 29.75, z0: 9.75, x1: 30.25, z1: 10.25 }),
    message: /outside the plate octagon/,
  },
  {
    name: "two footprints made to overlap",
    levels: [26, 27],
    apply: (l) => {
      const plants = l.furniture.flatMap((p, i) => (p.type === "tallPlant" ? [i] : []));
      setFootprint(l, plants[1], l.furniture[plants[0]].footprint as Rect);
    },
    message: /overlaps furniture block/,
  },
  {
    name: "a footprint added to the lift aisle",
    levels: [26, 27],
    apply: (l) => addFurniture(l, "chair", 0, (liftFrame(l.level).aisle.z0 + liftFrame(l.level).aisle.z1) / 2),
    message: /lift aisle/,
  },
  {
    name: "a blocker added across a doorway",
    levels: [26],
    apply: (l) => addFurniture(l, "plant", -6.5, -2.5),
    message: /not reachable/,
  },
  {
    name: "a partition removed",
    levels: [26],
    apply: (l) => {
      l.walkable.blockers = l.walkable.blockers.filter((b) => !b.partition);
    },
    message: /doorway|enclosed/,
  },
  {
    name: "a partition without height",
    levels: [26],
    apply: (l) => {
      l.walkable.blockers.find((b) => b.partition)!.height = 0;
    },
    message: /no height/,
  },
  {
    name: "a zone approach walled in",
    levels: [27],
    apply: (l) => addFurniture(l, "plant", 1.9, 3.9),
    message: /not reachable/,
  },
  // The Game Room's rules, one per game area.
  {
    name: "a chess table taken away",
    levels: [26],
    apply: (l) => {
      l.furniture.splice(l.furniture.findIndex((p) => p.type === "chessTable"), 1);
    },
    message: /2 chess tables/,
  },
  {
    name: "the oche moved off the throw line",
    levels: [26],
    apply: (l) => {
      l.furniture.find((p) => p.type === "oche")!.z += 0.1;
    },
    message: /from the board face, not 2\.37 m/,
  },
  {
    name: "the dartboard's bar stools taken away",
    levels: [26],
    apply: (l) => {
      l.furniture = l.furniture.filter((p) => !(p.type === "barStool" && p.cell === "darts"));
    },
    message: /2 bar stools/,
  },
  {
    name: "the ball rack taken away",
    levels: [26],
    apply: (l) => {
      l.furniture = l.furniture.filter((p) => p.type !== "ballRack");
    },
    message: /ball rack/,
  },
  {
    name: "the drawing screen moved out of the corner",
    levels: [26],
    apply: (l) => {
      const s = l.furniture.find((p) => p.type === "screenStand")!;
      s.footprint = { ...s.footprint!, x0: s.footprint!.x0 - 1, x1: s.footprint!.x1 - 1 };
    },
    message: /outside DRAW_CORNER_RECT/,
  },
  {
    name: "a bowling station walled in",
    levels: [26],
    apply: (l) => {
      for (const x of [9.6, 10.4, 11.2, 12.0, 12.8]) addFurniture(l, "plant", x, 9.4);
      addFurniture(l, "plant", 9.9, 5.5);
      addFurniture(l, "plant", 9.9, 6.3);
      addFurniture(l, "plant", 12.3, 5.5);
      addFurniture(l, "plant", 12.3, 6.3);
    },
    message: /bowling station .* not reachable/,
  },
  {
    name: "a desk added",
    levels: [26, 27],
    apply: (l) => {
      l.desks.push({
        id: "L1-D01", ordinal: 1, cell: "common", x: 0, z: 8, rot: 0, seat: [0, 8], approach: [0, 9], facing: 0,
      });
    },
    message: /desks must be empty/,
  },
];

describe("special layouts", () => {
  const level = fc.constantFrom(26, 27);
  const seed = fc.integer({ min: 0, max: 9999 });

  it("are deterministic, desk-free, independent of the seed and valid", () => {
    fc.assert(
      fc.property(level, seed, (L, s) => {
        const a = specialLayout(L as 26 | 27);
        expect(specialLayout(L as 26 | 27)).toEqual(a);
        expect(a.desks).toHaveLength(0);
        expect(layoutFor(L, s)).toEqual(a);
        expect(validateSpecialLayout(a)).toEqual([]);
        expect(validateLayout(layoutFor(L, s))).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });

  it("make every partition a wall blocker with a positive height", () => {
    const partitions = specialLayout(26).walkable.blockers.filter((b) => b.partition);
    expect(partitions.length).toBeGreaterThanOrEqual(6);
    for (const p of partitions) {
      expect(p.kind).toBe("wall");
      expect(p.partition).toBe(true);
      expect(p.height).toBe(2.7);
    }
    // The CEO suite's glass meeting room: three glass walls (the facade closes the fourth side).
    const ceo = specialLayout(27).walkable.blockers.filter((b) => b.partition);
    expect(ceo).toHaveLength(3);
    for (const p of ceo) expect(p.glass).toBe(true);
  });

  it("catch every injected fault", () => {
    fc.assert(
      fc.property(fc.constantFrom(...FAULTS), fc.constantFrom(26, 27), (fault, L) => {
        fc.pre(fault.levels.includes(L));
        const layout = clone(specialLayout(L as 26 | 27));
        expect(validateSpecialLayout(layout)).toEqual([]);
        fault.apply(layout);
        const violations = validateSpecialLayout(layout);
        expect(violations.length).toBeGreaterThan(0);
        expect(violations.some((v) => fault.message.test(v))).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("leaves the other levels without rules", () => {
    expect(validateLayout(layoutFor(0, 0))).toEqual([]);
    expect(validateLayout(layoutFor(5, 3))).toEqual([]);
  });
});
