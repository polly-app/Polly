import { afterEach, describe, expect, it } from "vitest";
import { LOTS } from "../../world/city";
import { departmentBuilding, towerHasInterior, type Building } from "../building";
import { DEFAULT_STUDIO_FURNITURE, lobbyDoor, STUDIO_DESKS, studioScreen } from "../deptLayouts";
import { insideOctagon, rectContains, rectInsideOctagon, rectsOverlap } from "../geom";
import { interiorStore } from "../interiorStore";
import { isWalkableIn } from "../interiorWalkable";
import { layoutFor } from "../layouts";
import { liftFrame, centreOf } from "../liftFrame";
import { findPath } from "../nav";
import { clearHeight } from "../shell";

const buildings: Building[] = LOTS.slice(1)
  .map((lot, i) => (towerHasInterior(lot) ? departmentBuilding(`plot-tower-${i + 1}`, lot, { id: `d${i}`, name: "Studio" }, null) : null))
  .filter((b): b is Building => b !== null);

const looks = [
  null,
  { key: "alt", palette: {}, halloween: {}, furniture: { workplace: "diningTable", lounge: "leatherSofa", table: "diningTable", plant: "planter", rug: "rug", storage: "bookcase" } as const },
];

afterEach(() => interiorStore.reset());

describe("department tower layouts", () => {
  it("covers the chamfered and stepped towers", () => {
    expect(buildings.length).toBeGreaterThanOrEqual(6);
  });

  for (const look of looks) {
    it(`fit every tower's plate, keep clear of each other and reach every desk from the lift (${look ? "alternative" : "default"} furniture)`, () => {
      for (const base of buildings) {
        const b: Building = { ...base, id: `${base.id}:${look?.key ?? "d"}`, look: look ? { ...look, furniture: { ...DEFAULT_STUDIO_FURNITURE, ...look.furniture } } : null };
        interiorStore.reset();
        interiorStore.setBuilding(b);
        const plate = b.plates[0];
        for (let level = 0; level <= b.maxLevel; level++) {
          const layout = layoutFor(level, 1000);
          const where = `${b.id} level ${level}`;
          const solid = layout.furniture.filter((p) => p.footprint);
          for (const p of layout.furniture) {
            const r = p.footprint ?? { x0: p.x - 0.01, z0: p.z - 0.01, x1: p.x + 0.01, z1: p.z + 0.01 };
            expect(rectInsideOctagon(r, 0.1, plate), `${where}: ${p.type} at ${p.x}, ${p.z}`).toBe(true);
          }
          const lift = liftFrame(level);
          for (let i = 0; i < solid.length; i++) {
            expect(rectsOverlap(solid[i].footprint!, lift.core), `${where}: ${solid[i].type} in the Core`).toBe(false);
            expect(rectsOverlap(solid[i].footprint!, lift.liftLobby), `${where}: ${solid[i].type} in the lift lobby`).toBe(false);
            for (let j = i + 1; j < solid.length; j++)
              expect(rectsOverlap(solid[i].footprint!, solid[j].footprint!), `${where}: ${solid[i].type} and ${solid[j].type}`).toBe(false);
          }
          const from = centreOf(lift.liftLobby);
          expect(isWalkableIn(layout, from[0], from[1]), `${where}: lift lobby`).toBe(true);
          if (level === 0) {
            const door = lobbyDoor(b);
            expect(isWalkableIn(layout, door.arrive.x, door.arrive.z), `${where}: arrival`).toBe(true);
            expect(findPath(layout, [door.arrive.x, door.arrive.z], from), `${where}: arrival to lift`).not.toBeNull();
            // The doormat is on the floor and reachable.
            const mat = centreOf(door.exit);
            expect(insideOctagon(mat[0], mat[1] - 0.3, 0.3, plate)).toBe(true);
            expect(rectContains(door.exit, door.arrive.x, door.arrive.z)).toBe(false);
            expect(layout.desks).toEqual([]);
          } else {
            expect(layout.desks.length).toBe(STUDIO_DESKS);
            expect(new Set(layout.desks.map((d) => d.id)).size).toBe(STUDIO_DESKS);
            for (const d of layout.desks) expect(findPath(layout, from, d.approach), `${where}: desk ${d.id}`).not.toBeNull();
            // The wall screen: under the ceiling, inside the walls, with room to stand in front of it.
            const s = studioScreen(b, level);
            expect(s.y + s.h / 2).toBeLessThan(clearHeight(level));
            expect(s.y - s.h / 2).toBeGreaterThan(0.2);
            expect(insideOctagon(s.x, s.z + s.w / 2, 0, plate)).toBe(true);
            expect(findPath(layout, from, [s.x + 3.0, s.z + 3.0]), `${where}: in front of the screen`).not.toBeNull();
          }
        }
      }
    });
  }
});
