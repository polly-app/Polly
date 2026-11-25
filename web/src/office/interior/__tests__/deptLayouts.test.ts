import { afterEach, describe, expect, it } from "vitest";
import { LOTS } from "../../world/city";
import { departmentBuilding, towerHasInterior, type Building } from "../building";
import { DEFAULT_STUDIO_FURNITURE, lobbyDoor, STUDIO_DESKS, studioPosterScreen, studioScreen } from "../deptLayouts";
import { insideOctagon, rectContains, rectInsideOctagon, rectsOverlap } from "../geom";
import { interiorStore } from "../interiorStore";
import { isWalkableIn } from "../interiorWalkable";
import { layoutFor } from "../layouts";
import { liftFrame, centreOf } from "../liftFrame";
import { findPath } from "../nav";
import { ringLow } from "../RingPendants";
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
            // A studio's height: a loft's, in every tower, the screen with wall to spare over it.
            expect(clearHeight(level), `${where}: ceiling`).toBeGreaterThan(4.4);
            expect(clearHeight(level) - (s.y + s.h / 2), `${where}: wall over the screen`).toBeGreaterThan(0.5);
            // The posters screen: the review wall's screen's size, on its own full-height wall in
            // front of the front glass, facing the lift, level with the review wall's screen, clear
            // of the furniture and walked up to from the lift.
            const p = studioPosterScreen(b, level)!;
            expect(p.w / p.h).toBeCloseTo(16 / 9);
            expect(p.w).toBeCloseTo(s.w);
            expect(p.yaw).toBeCloseTo(Math.PI);
            expect(p.h).toBeCloseTo(s.h);
            expect(p.y).toBeCloseTo(s.y);
            expect(p.z - lift.liftLobby.z1, `${where}: posters wall across the floor from the lift`).toBeGreaterThan(8);
            const walls = layout.features!.filter((f) => f.finish === "accentLobby");
            const pw = walls.find((f) => f.rect.x0 < 0 && f.rect.x1 > 0 && f.rect.z0 > p.z);
            expect(pw, `${where}: the posters wall`).toBeDefined();
            expect(pw!.rect.z0 - p.z).toBeLessThan(0.1);
            expect(pw!.rect.x1 - pw!.rect.x0).toBeGreaterThan(p.w + 0.3);
            expect(pw!.y1, `${where}: posters wall full height`).toBeCloseTo(clearHeight(level));
            // The ring over the shared table hangs clear over the screen's top, never across it.
            expect(ringLow(clearHeight(level)), `${where}: ring over the posters screen`).toBeGreaterThan(p.y + p.h / 2);
            expect(rectInsideOctagon(pw!.rect, 0.1, plate)).toBe(true);
            for (const piece of solid) expect(rectsOverlap(piece.footprint!, { x0: pw!.rect.x0 - 0.6, z0: pw!.rect.z0 - 0.6, x1: pw!.rect.x1 + 0.6, z1: pw!.rect.z1 + 0.6 }), `${where}: ${piece.type} by the posters wall`).toBe(false);
            const front = p.z - 1.6;
            expect(isWalkableIn(layout, 0, front), `${where}: in front of the posters screen`).toBe(true);
            expect(findPath(layout, from, [0, front]), `${where}: walk to the posters screen`).not.toBeNull();
          }
        }
      }
    });
  }

  it("leaves the posters wall out of the UI Studio's floors", () => {
    const base = buildings[0];
    const media: Building = { ...base, id: `${base.id}:media`, look: { key: "media", palette: {}, halloween: {}, furniture: DEFAULT_STUDIO_FURNITURE, wall: "media" } };
    const designs: Building = { ...base, id: `${base.id}:designs`, look: { ...media.look!, key: "designs", wall: "designs" } };
    expect(studioPosterScreen(media, 1)).not.toBeNull();
    expect(studioPosterScreen(designs, 1)).toBeNull();
    interiorStore.setBuilding(media);
    const withPosters = layoutFor(1, 1000).features!.length;
    interiorStore.setBuilding(designs);
    expect(layoutFor(1, 1000).features!.length).toBe(withPosters - 2);
  });
});
