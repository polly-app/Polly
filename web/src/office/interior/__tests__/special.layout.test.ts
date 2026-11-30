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

function addFurniture(l: FloorLayout, type: "plant" | "chair", x: number, z: number): void {
  const p = place(type, x, z, 0, "common");
  l.furniture.push(p);
  l.walkable.blockers.push({ rect: { ...(p.footprint as Rect) }, height: p.height, kind: "furniture" });
}

type Fault = { name: string; levels: number[]; apply: (l: FloorLayout) => void; message: RegExp };

/** The plant types: the CEO office's tall plants, the Game Room's potted ones. */
const PLANTS: string[] = ["tallPlant", "plantBanana", "plantPalm", "plantMonstera", "plantFern"];
const firstPlant = (l: FloorLayout): number => l.furniture.findIndex((p) => PLANTS.includes(p.type));

const FAULTS: Fault[] = [
  {
    name: "a footprint moved into the Core",
    levels: [26, 27],
    apply: (l) => {
      const z = liftFrame(l.level).core.z0 + 1;
      setFootprint(l, firstPlant(l), { x0: 2.75, z0: z - 0.25, x1: 3.25, z1: z + 0.25 });
    },
    message: /overlaps the Core/,
  },
  {
    name: "a footprint moved outside the octagon",
    levels: [26, 27],
    apply: (l) => setFootprint(l, firstPlant(l), { x0: 29.75, z0: 9.75, x1: 30.25, z1: 10.25 }),
    message: /outside the plate octagon/,
  },
  {
    name: "two footprints made to overlap",
    levels: [26, 27],
    apply: (l) => {
      const plants = l.furniture.flatMap((p, i) => (PLANTS.includes(p.type) ? [i] : []));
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
    name: "a partition removed",
    levels: [27],
    apply: (l) => {
      l.walkable.blockers = l.walkable.blockers.filter((b) => !b.partition);
    },
    message: /glass walls/,
  },
  {
    name: "a partition without height",
    levels: [27],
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
      // The board faces east: off the line is along x.
      l.furniture.find((p) => p.type === "oche")!.x -= 0.1;
    },
    message: /from the board face, not 2\.37 m/,
  },
  {
    name: "the ball return taken away",
    levels: [26],
    apply: (l) => {
      l.furniture = l.furniture.filter((p) => p.type !== "ballReturn");
    },
    message: /ball return/,
  },
  {
    name: "the pool table taken away",
    levels: [26],
    apply: (l) => {
      l.furniture = l.furniture.filter((p) => p.type !== "poolTable");
    },
    message: /pool table/,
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
      // A ring of plants round lane 1's approach: the lanes close it on the pin side.
      for (let x = 9.9; x <= 14.15; x += 0.5) addFurniture(l, "plant", x, 10.7);
      for (let z = 7.6; z <= 10.7; z += 0.5) {
        addFurniture(l, "plant", 9.9, z);
        addFurniture(l, "plant", 14.15, z);
      }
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
    // The Game Room is one open floor.
    expect(partitions).toHaveLength(0);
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
