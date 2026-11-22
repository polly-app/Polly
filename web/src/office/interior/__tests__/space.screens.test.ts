import { afterEach, describe, expect, it } from "vitest";
import { boardPlace } from "../../teams/boardPlace";
import { LOTS } from "../../world/city";
import { departmentBuilding, type Building, towerHasInterior } from "../building";
import { DEFAULT_STUDIO_FURNITURE, studioSpaceScreen, studioScreen } from "../deptLayouts";
import { FURNITURE_SIZE } from "../furniture";
import { insideOctagon, rectContains } from "../geom";
import { interiorStore } from "../interiorStore";
import { isWalkableIn } from "../interiorWalkable";
import { layoutFor } from "../layouts";
import { centreOf, liftFrame } from "../liftFrame";
import { findPath } from "../nav";
import { OFFICE_SPACE_SCREENS, OFFICE_SCREENS, SCREEN_BEZEL, STUDIO_SPACE_SCREENS } from "../spaceScreens";
import { cellAt, clearHeight } from "../shell";
import type { Feature, FloorLayout, SpaceScreen } from "../types";

afterEach(() => interiorStore.reset());

/** The screen's way out (its normal) and along (to its right, seen from the front). */
const axes = (s: SpaceScreen) => ({ n: [Math.sin(s.yaw), Math.cos(s.yaw)] as const, a: [Math.cos(s.yaw), -Math.sin(s.yaw)] as const });

/** The bezel behind a screen and the painted wall behind that, or nulls. */
function mounting(layout: FloorLayout, s: SpaceScreen): { bezel: Feature | null; wall: Feature | null } {
  const { n } = axes(s);
  const behind = (d: number) => [s.x - n[0] * d, s.z - n[1] * d] as const;
  const features = layout.features ?? [];
  const [bx, bz] = behind(SCREEN_BEZEL.standOff + SCREEN_BEZEL.depth / 2);
  const bezel = features.find((f) => f.finish === "display" && rectContains(f.rect, bx, bz)) ?? null;
  const [wx, wz] = behind(SCREEN_BEZEL.standOff + SCREEN_BEZEL.depth + 0.05);
  const wall = features.find((f) => f.finish !== "display" && rectContains(f.rect, wx, wz)) ?? null;
  return { bezel, wall };
}

function expectHung(layout: FloorLayout, s: SpaceScreen, where: string, plate = undefined as Parameters<typeof insideOctagon>[3]) {
  const { a } = axes(s);
  for (const side of [-1, 1]) expect(insideOctagon(s.x + a[0] * side * (s.w / 2), s.z + a[1] * side * (s.w / 2), 0.2, plate), `${where}: ${s.id} inside the plate`).toBe(true);
  expect(s.w / s.h, `${where}: ${s.id} is 16:9`).toBeCloseTo(16 / 9, 6);
  const { bezel, wall } = mounting(layout, s);
  expect(bezel, `${where}: ${s.id} has its bezel`).not.toBeNull();
  expect(wall, `${where}: ${s.id} hangs on a wall`).not.toBeNull();
  expect(wall!.finish).toBe("accentLobby");
  expect(bezel!.y0).toBeLessThan(s.y - s.h / 2);
  expect(bezel!.y1).toBeGreaterThan(s.y + s.h / 2);
  expect(bezel!.y1, `${where}: ${s.id} under its wall's top`).toBeLessThan(wall!.y1);
}

describe("space screens on the HQ office floors", () => {
  it("are two a floor, one by each desk pod, on its own accent wall, numbered with the desks", () => {
    for (const seed of [1000, 0, 7, 4242, 9999])
      for (let level = 1; level <= 25; level++) {
        const layout = layoutFor(level, seed);
        const where = `seed ${seed} level ${level}`;
        const screens = layout.spaceScreens ?? [];
        expect(screens.map((s) => s.id), where).toEqual([`L${level}-S1`, `L${level}-S2`]);
        expect(screens.length).toBe(OFFICE_SPACE_SCREENS);
        // P1 is beside desks 1 to 4, P2 beside desks 5 to 8.
        expect(cellAt(screens[0].x, screens[0].z)).toBe(layout.desks[0].cell);
        expect(cellAt(screens[1].x, screens[1].z)).toBe(layout.desks[4].cell);
        const from = centreOf(liftFrame(level).liftLobby);
        for (const s of screens) {
          expectHung(layout, s, where);
          expect(s.y + s.h / 2 + SCREEN_BEZEL.margin).toBeLessThanOrEqual(OFFICE_SCREENS.wallH - 0.15);
          // Clear of the credenza under it.
          expect(s.y - s.h / 2 - SCREEN_BEZEL.margin).toBeGreaterThan(FURNITURE_SIZE.credenza.h + 0.1);
          const { n, a } = axes(s);
          // Its pod: the nearest desk edge at least 3 m in front of it, and every desk in front.
          for (const d of layout.desks.filter((d) => d.cell === cellAt(s.x, s.z))) {
            const ahead = (d.x - s.x) * n[0] + (d.z - s.z) * n[1];
            expect(ahead - FURNITURE_SIZE.desk.w / 2, `${where}: ${d.id} in front of ${s.id}`).toBeGreaterThanOrEqual(3.0);
          }
          // Room to stand in front, reached from the lift.
          for (const t of [-0.6, 0, 0.6]) {
            const p: [number, number] = [s.x + n[0] * 2.0 + a[0] * t, s.z + n[1] * 2.0 + a[1] * t];
            expect(isWalkableIn(layout, p[0], p[1]), `${where}: in front of ${s.id}`).toBe(true);
            expect(findPath(layout, from, p), `${where}: walk to ${s.id}`).not.toBeNull();
          }
          // Two standing places facing it.
          const stands = (layout.spots ?? []).filter((p) => p.pose === "stand" && Math.hypot(p.x - s.x, p.z - s.z) < 2.6);
          expect(stands.length, `${where}: standing places at ${s.id}`).toBe(2);
          for (const p of stands) expect(Math.cos(p.yaw - (s.yaw + Math.PI))).toBeCloseTo(1, 6);
        }
      }
  });

  it("leave the team task board on the meeting room's display", () => {
    for (const seed of [1000, 7, 4242])
      for (let level = 1; level <= 25; level++) {
        const layout = layoutFor(level, seed);
        const place = boardPlace(layout)!;
        for (const s of layout.spaceScreens ?? []) expect(Math.hypot(place.x - s.x, place.z - s.z), `seed ${seed} level ${level}`).toBeGreaterThan(2);
      }
  });

  it("are not on the lobby, the Amenity floor or the CEO office", () => {
    for (const level of [0, 26, 27]) expect(layoutFor(level, 1000).spaceScreens ?? []).toEqual([]);
  });
});

describe("space screens on the studio floors", () => {
  const buildings: Building[] = LOTS.slice(1)
    .map((lot, i) => (towerHasInterior(lot) ? departmentBuilding(`plot-tower-${i + 1}`, lot, { id: `d${i}`, name: "Studio" }, null) : null))
    .filter((b): b is Building => b !== null);
  const looks = [null, { key: "alt", palette: {}, halloween: {}, furniture: { ...DEFAULT_STUDIO_FURNITURE, workplace: "diningTable", lounge: "leatherSofa", storage: "credenza", plant: "planter" } as const }];

  it("are one a floor, facing the studio's wall across the floor, its twin in size and height", () => {
    expect(buildings.length).toBeGreaterThanOrEqual(6);
    for (const look of looks)
      for (const base of buildings) {
        const b: Building = { ...base, id: `${base.id}:${look?.key ?? "d"}`, look };
        interiorStore.reset();
        interiorStore.setBuilding(b);
        const plate = b.plates[0];
        expect(layoutFor(0, 1000).spaceScreens ?? []).toEqual([]);
        for (let level = 1; level <= b.maxLevel; level++) {
          const layout = layoutFor(level, 1000);
          const where = `${b.id} level ${level}`;
          const screens = layout.spaceScreens ?? [];
          expect(screens.length, where).toBe(STUDIO_SPACE_SCREENS);
          const s = screens[0];
          expect(s.id).toBe(`L${level}-S1`);
          // The wall screen's spot is where it always was: in front of the review wall, facing +x.
          const wall = studioScreen(b, level);
          expect(wall.x).toBeCloseTo(-(plate.half - 1.0) + 0.08 + 0.04, 9);
          expect(wall.yaw).toBeCloseTo(Math.PI / 2, 9);
          // The space screen mirrors it.
          const spot = studioSpaceScreen(b, level);
          expect([s.x, s.y, s.z, s.w, s.h]).toEqual([spot.x, spot.y, spot.z, spot.w, spot.h].map((v) => expect.closeTo(v, 9)));
          expect(s.x).toBeCloseTo(-wall.x, 9);
          expect(Math.cos(s.yaw - spot.yaw)).toBeCloseTo(1, 9);
          expect(s.y + s.h / 2).toBeLessThan(clearHeight(level));
          expectHung(layout, s, where, plate);
          // Room in front of it, reached from the lift.
          const from = centreOf(liftFrame(level).liftLobby);
          for (const dz of [-1, 0, 1]) expect(findPath(layout, from, [s.x - 2.0, s.z + dz]), `${where}: in front of the space screen`).not.toBeNull();
          // The pod's far chairs keep 2 m clear in front of it.
          for (const d of layout.desks) expect(s.x - d.seat[0], `${where}: ${d.id}`).toBeGreaterThan(2.0 + FURNITURE_SIZE.chair.d / 2);
        }
      }
  });
});
