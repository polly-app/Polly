import { afterEach, describe, expect, it } from "vitest";
import { LOTS } from "../../world/city";
import { HQ_GRID } from "../../world/hqGrid";
import { towerGrid } from "../../world/towerGrid";
import { compactPlate, currentBuilding, departmentBuilding, HQ_BUILDING, isHq, MIN_COMPACT_HALF, STUDIO_STOREY, towerFloors, towerHasInterior } from "../building";
import { ceilingY, floorY } from "../dimensions";
import { cachedFloors, EMPTY_CACHE, levelOfKey } from "../floorCache";
import { floorKey } from "../floorKey";
import { HQ, localToWorld, worldToLocal } from "../hqFrame";
import { interiorStore } from "../interiorStore";
import { layoutFor } from "../layouts";
import { liftFrame } from "../liftFrame";
import { paletteFor } from "../palette";
import { plateFor, PLATES } from "../specialFloors";
import { kitFor } from "../furnitureKit";
import { themedMaterial } from "../sharedGfx";

const towers = LOTS.slice(1);
const dept = (i: number) => {
  const lot = towers[i];
  return departmentBuilding(`plot-tower-${i + 1}`, lot, { id: `dept-${i}`, name: "Studio" }, null);
};
const firstEnterable = () => towers.findIndex((l) => towerHasInterior(l));

afterEach(() => interiorStore.reset());

describe("the current building", () => {
  it("is the HQ by default, with the HQ's own numbers", () => {
    expect(currentBuilding()).toBe(HQ_BUILDING);
    expect(isHq()).toBe(true);
    expect(HQ_BUILDING.lot).toBe(HQ);
    expect(HQ_BUILDING.plates).toBe(PLATES);
    expect(HQ_BUILDING.grid).toBe(HQ_GRID);
    expect(PLATES.map((p) => p.id)).toEqual(["0", "1", "2"]);
    expect(floorKey(3, 1000, "default")).toBe("3:1000:default");
    expect(floorKey(27, 1000, "default")).toBe("27:default");
    expect(levelOfKey("3:1000:default")).toBe(3);
  });

  it("replays every tower's facade grid from its seed", () => {
    for (const lot of towers) {
      const g = towerGrid(lot);
      expect(g.lobbyH).toBe(7);
      expect(g.floorH).toBeGreaterThanOrEqual(3.7);
      expect(g.floorH).toBeLessThanOrEqual(4.2);
      expect(g.firstTierTop).toBeLessThanOrEqual(lot.height + 1e-9);
    }
  });

  it("gives chamfered and stepped towers a compact plate inside their footprint, and no plate to round or terraced ones", () => {
    let enterable = 0;
    for (const [i, lot] of towers.entries()) {
      const plate = compactPlate(`plot-tower-${i + 1}`, lot);
      if (lot.style === "round" || lot.style === "tiers") {
        expect(plate).toBeNull();
        continue;
      }
      if (!plate) continue;
      enterable++;
      expect(plate.half).toBeGreaterThanOrEqual(MIN_COMPACT_HALF);
      expect(plate.diag).toBeCloseTo(2 * plate.half - plate.chamfer, 9);
      // Every corner of the octagon is inside the tower's lowest tier.
      const c = lot.style === "chamfer" ? Math.min(lot.w, lot.d) * 0.22 : 0;
      for (const [x, z] of [
        [plate.half, plate.half - plate.chamfer],
        [plate.half - plate.chamfer, plate.half],
      ]) {
        expect(x).toBeLessThanOrEqual(lot.w / 2);
        expect(z).toBeLessThanOrEqual(lot.d / 2);
        expect(x + z).toBeLessThanOrEqual(lot.w / 2 + lot.d / 2 - c + 1e-9);
      }
      expect(towerFloors(lot)).toBeGreaterThanOrEqual(1);
    }
    expect(enterable).toBeGreaterThanOrEqual(6);
  });

  it("switches the frame, the plates, the heights and every key with the building, and clears what was ready", () => {
    const i = firstEnterable();
    const b = dept(i)!;
    interiorStore.markReady(0);
    const hqLift = liftFrame(0);
    const hqKey = floorKey(1, 1000, "default");
    const hqLobby = layoutFor(0, 1000);

    expect(interiorStore.setBuilding(b)).toBe(true);
    expect(currentBuilding()).toBe(b);
    expect(interiorStore.get().building).toBe(b.id);
    expect(interiorStore.get().ready).toEqual({});
    // The frame is the tower's.
    const [wx, wz] = localToWorld(0, 0);
    expect(wx).toBeCloseTo(b.lot.x, 9);
    expect(wz).toBeCloseTo(b.lot.z, 9);
    const [lx, lz] = worldToLocal(b.lot.x, b.lot.z);
    expect(Math.hypot(lx, lz)).toBeLessThan(1e-9);
    // One plate for every level, its own lift frame, its own grid.
    expect(plateFor(b.maxLevel)).toBe(b.plates[0]);
    // No top: a floor past the tower's storeys is drawn in one of them, round again from the first.
    expect(plateFor(b.maxLevel + 1)).toBe(b.plates[0]);
    expect(floorY(b.maxLevel + 1, 0)).toBeCloseTo(floorY(1, 0), 9);
    expect(() => plateFor(-1)).toThrow(RangeError);
    expect(liftFrame(0)).not.toBe(hqLift);
    expect(floorY(1, 0)).toBeCloseTo(b.grid.lobbyH + b.grid.slab, 9);
    expect(ceilingY(1, 0) - floorY(1, 0)).toBeCloseTo(b.grid.floorH - b.grid.slab, 9);
    // Studio storeys of their own: a loft's height, whatever the tower's facade rows are.
    expect(b.grid.floorH).toBe(STUDIO_STOREY.floorH);
    expect(ceilingY(1, 0) - floorY(1, 0)).toBeCloseTo(STUDIO_STOREY.floorH - STUDIO_STOREY.slab, 9);
    expect(b.grid.lobbyH).toBe(towerGrid(b.lot).lobbyH);
    // Keys never collide with the HQ's.
    expect(floorKey(1, 1000, "default")).not.toBe(hqKey);
    expect(levelOfKey(floorKey(2, 1000, "default"))).toBe(2);
    expect(layoutFor(0, 1000)).not.toBe(hqLobby);
    const s = cachedFloors(EMPTY_CACHE, { level: 0, seed: 1000, theme: "default", pending: null, listed: () => true });
    expect(s.order.every((k) => k.startsWith(`${b.id}|`))).toBe(true);
  });

  it("refuses to change building while the player is inside", () => {
    const b = dept(firstEnterable())!;
    interiorStore.enter();
    expect(interiorStore.setBuilding(b)).toBe(false);
    expect(currentBuilding()).toBe(HQ_BUILDING);
  });

  it("serves only the tower's own floors in the lift", () => {
    const b = dept(firstEnterable())!;
    interiorStore.setBuilding(b);
    interiorStore.enter();
    expect(interiorStore.startRide(27)).toBe(false);
    expect(interiorStore.startRide(b.maxLevel)).toBe(true);
    expect(interiorStore.get().ride!.path).toEqual(Array.from({ length: b.maxLevel }, (_, i) => i + 1));
  });

  it("lays a department's colours over the theme without touching the HQ's palette or materials", () => {
    const hqPalette = paletteFor("default");
    const hqWall = hqPalette.wall.getHexString();
    const hqKit = kitFor("default");
    const hqMat = themedMaterial("default", "sofa");
    const base = dept(firstEnterable())!;
    const look = { key: "test-look", palette: { wall: "#123456", sofa: "#654321", nonsense: "#ffffff", rug: "red" }, halloween: { sofa: "#222222" }, furniture: base.look?.furniture ?? (undefined as never) };
    interiorStore.setBuilding({ ...base, id: `${base.id}:look`, look: { ...look, furniture: { workplace: "desk", lounge: "sofa", table: "meetingTable", plant: "tallPlant", rug: "rugLarge", storage: "shelf" } } });
    const p = paletteFor("default");
    expect(p).not.toBe(hqPalette);
    expect(p.wall.getHexString()).toBe("123456");
    expect(p.sofa.getHexString()).toBe("654321");
    expect(p.rug.getHexString()).toBe(hqPalette.rug.getHexString());
    expect(paletteFor("halloween").sofa.getHexString()).toBe("222222");
    expect(kitFor("default")).not.toBe(hqKit);
    expect(themedMaterial("default", "sofa")).not.toBe(hqMat);
    interiorStore.reset();
    expect(paletteFor("default")).toBe(hqPalette);
    expect(hqPalette.wall.getHexString()).toBe(hqWall);
    expect(kitFor("default")).toBe(hqKit);
    expect(themedMaterial("default", "sofa")).toBe(hqMat);
  });
});
