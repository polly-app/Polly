// A department's tower is walked into through a doorway, as the HQ is: its entrance geometry, the
// steps' floor height, the doorway crossing, the rays through the open doorway, and which
// building's lobby is loaded outdoors.
import { BoxGeometry, Mesh, MeshBasicMaterial } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { OFFERED_PLOTS } from "../../departments/plots";
import { addCollider, addColliderHole, raycastBuildings } from "../../world/colliders";
import { lotPoint } from "../../world/city";
import { VESTIBULE } from "../../world/vestibule";
import { departmentBuilding, entranceDrop, HQ_BUILDING, TOWER_LOBBY_LIFT, towerEntrance } from "../building";
import { deptLayout } from "../deptLayouts";
import { ENTRANCE } from "../dimensions";
import { doorwayOf, entranceCrossing, inDoorway } from "../entrance";
import { APPROACH, handsOver, lobbyDistance, outdoorBuilding } from "../approach";

const towers = OFFERED_PLOTS.map((p) => departmentBuilding(p.id, p.lot, { id: `d-${p.id}`, name: "Studio" }, null)!);

describe("towerEntrance", () => {
  it("exists for every tower a department is offered, none for the HQ's lot style", () => {
    for (const p of OFFERED_PLOTS) expect(towerEntrance(p.lot)).not.toBeNull();
  });

  it("opens only the plate's front, through the vestibule, with the threshold inside it", () => {
    for (const b of towers) {
      const e = towerEntrance(b.lot)!;
      const plate = b.plates[0];
      expect(e.window).toBeCloseTo(plate.half - plate.chamfer, 6);
      // The window never reaches a side or a corner of the tower.
      const towerCorner = b.lot.style === "chamfer" ? Math.min(b.lot.w, b.lot.d) * 0.22 : 0;
      expect(e.window).toBeLessThan(b.lot.w / 2 - towerCorner);
      expect(e.door.halfWidth).toBeLessThan(VESTIBULE.halfWidth);
      expect(e.door.z0).toBeLessThan(e.facadeZ + VESTIBULE.back);
      expect(e.door.z1).toBeGreaterThan(e.facadeZ + VESTIBULE.front);
      expect(e.thresholdZ).toBeGreaterThan(e.steps.bottom);
      expect(e.thresholdZ).toBeLessThan(e.facadeZ + VESTIBULE.front);
      expect(e.door.frontHeight).toBeLessThan(VESTIBULE.transom);
    }
  });

  it("is walkable from past the threshold into the lobby", () => {
    for (const b of towers) {
      const e = towerEntrance(b.lot)!;
      const [corridor] = deptLayout(b, 0).walkable.extensions;
      expect(corridor).toEqual(e.corridor);
      expect(corridor.z0).toBeLessThan(e.plateFront);
      expect(corridor.z1).toBeGreaterThan(e.thresholdZ + 0.5);
      expect(deptLayout(b, 1).walkable.extensions).toEqual([]);
    }
  });
});

describe("entranceDrop", () => {
  it("is the lobby floor indoors, the paving in front of the steps, and steps no more than a kerb between", () => {
    for (const b of towers) {
      const e = towerEntrance(b.lot)!;
      expect(entranceDrop(b, e.plateFront - 1)).toBe(0);
      expect(entranceDrop(b, e.steps.top)).toBe(0);
      expect(entranceDrop(b, e.thresholdZ)).toBeCloseTo(TOWER_LOBBY_LIFT, 9);
      for (let z = e.steps.top; z < e.steps.bottom; z += 0.05) expect(entranceDrop(b, z + 0.05) - entranceDrop(b, z)).toBeLessThan(0.05);
    }
  });

  it("is always 0 in the HQ", () => {
    for (const z of [0, 17, 19, 25]) expect(entranceDrop(HQ_BUILDING, z)).toBe(0);
  });
});

describe("doorwayOf", () => {
  it("is the HQ's doorway for the HQ", () => {
    expect(doorwayOf(HQ_BUILDING)).toEqual({ thresholdZ: ENTRANCE.thresholdZ, halfWidth: ENTRANCE.halfWidth, height: ENTRANCE.height, facadeZ: ENTRANCE.facadeZ });
  });

  it("enters and leaves a tower through its doorway only", () => {
    const b = towers[0];
    const door = doorwayOf(b)!;
    const z = door.thresholdZ;
    expect(entranceCrossing([0, z + 0.2], [0, z - 0.2], false, 0, door)).toBe("enter");
    expect(entranceCrossing([0, z - 0.2], [0, z + 0.2], true, 0, door)).toBe("exit");
    expect(entranceCrossing([door.halfWidth + 0.1, z + 0.2], [door.halfWidth + 0.1, z - 0.2], false, 0, door)).toBeNull();
  });
});

describe("inDoorway", () => {
  it("holds an outdoor player standing between a doorway's threshold and its facade", () => {
    for (const b of [HQ_BUILDING, towers[0]]) {
      const door = doorwayOf(b)!;
      const mid = (door.thresholdZ + door.facadeZ) / 2;
      expect(inDoorway([0, mid], false, door)).toBe(true);
      expect(inDoorway([0, door.thresholdZ], false, door)).toBe(true);
      // Already inside, outside the plane, beside the opening, or deep in the lobby: no.
      expect(inDoorway([0, mid], true, door)).toBe(false);
      expect(inDoorway([0, door.thresholdZ + 0.05], false, door)).toBe(false);
      expect(inDoorway([door.halfWidth + 0.05, mid], false, door)).toBe(false);
      expect(inDoorway([0, door.facadeZ - 2], false, door)).toBe(false);
    }
  });
});

describe("handsOver", () => {
  it("moves the interior to a lobby clearly nearer the camera, and only then", () => {
    const b = towers[0];
    const y = HQ_BUILDING.lot.baseY + APPROACH.centreY;
    // At the HQ's doors, with the interior still in a tower: the HQ takes over.
    const [hx, hz] = lotPoint(HQ_BUILDING.lot, 0, HQ_BUILDING.lot.d / 2 + 5);
    expect(handsOver(b, towers, hx, y, hz)).toBe(true);
    expect(handsOver(HQ_BUILDING, towers, hx, y, hz)).toBe(false);
    // In front of the tower with the interior in the HQ: the tower takes over.
    const [tx, tz] = lotPoint(b.lot, 0, b.lot.d / 2 + 6);
    expect(handsOver(HQ_BUILDING, towers, tx, b.lot.baseY + APPROACH.centreY, tz)).toBe(true);
    expect(handsOver(b, towers, tx, b.lot.baseY + APPROACH.centreY, tz)).toBe(false);
  });

  it("keeps the current lobby while the other is not nearer by the handover margin", () => {
    const b = towers[0];
    const [ax, az] = [HQ_BUILDING.lot.x, HQ_BUILDING.lot.z];
    const [bx, bz] = [b.lot.x, b.lot.z];
    // Points along the line between the two lobbies, from the HQ to the tower.
    for (let k = 0; k <= 1; k += 0.05) {
      const x = ax + (bx - ax) * k;
      const z = az + (bz - az) * k;
      const y = b.lot.baseY + APPROACH.centreY;
      const dHq = lobbyDistance(HQ_BUILDING, x, y, z);
      const dB = lobbyDistance(b, x, y, z);
      if (Math.abs(dHq - dB) <= APPROACH.handover) {
        expect(handsOver(HQ_BUILDING, towers, x, y, z)).toBe(false);
        expect(handsOver(b, towers, x, y, z)).toBe(false);
      }
    }
  });
});

describe("collider holes", () => {
  const offs: (() => void)[] = [];
  afterEach(() => offs.splice(0).forEach((off) => off()));

  it("let rays through an open doorway, and only while it is open", () => {
    // A thin pane at z = 5, 4 m wide; the ray goes along +z at chest height.
    const pane = new Mesh(new BoxGeometry(4, 3, 0.05).translate(0, 1.5, 5), new MeshBasicMaterial());
    offs.push(addCollider(pane));
    expect(raycastBuildings(0, 1.3, 0, 0, 0, 1, 20)).toBeCloseTo(4.975, 3);
    const open = { value: 0 };
    offs.push(addColliderHole({ x: 0, z: 0, ry: 0, x0: -1, x1: 1, z0: 4, z1: 6, y0: 0, y1: 2.5, open }));
    expect(raycastBuildings(0, 1.3, 0, 0, 0, 1, 20)).toBeCloseTo(4.975, 3);
    open.value = 1;
    expect(raycastBuildings(0, 1.3, 0, 0, 0, 1, 20)).toBe(20);
    // Beside the doorway, or over it, the pane still stops the ray.
    expect(raycastBuildings(1.5, 1.3, 0, 0, 0, 1, 20)).toBeCloseTo(4.975, 3);
    expect(raycastBuildings(0, 2.8, 0, 0, 0, 1, 20)).toBeCloseTo(4.975, 3);
  });
});

describe("outdoorBuilding", () => {
  it("is the HQ far from every walk-in tower, and the nearest tower within reach of one", () => {
    const b = towers[0];
    expect(outdoorBuilding(towers, b.lot.x + 500, 2, b.lot.z + 500)).toBe(HQ_BUILDING);
    const [x, z] = lotPoint(b.lot, 0, b.lot.d / 2 + 20);
    const d = Math.hypot(x - b.lot.x, z - b.lot.z);
    expect(d).toBeLessThan(APPROACH.show);
    expect(outdoorBuilding(towers, x, b.lot.baseY + APPROACH.centreY, z)).toBe(b);
    expect(outdoorBuilding([], x, b.lot.baseY + APPROACH.centreY, z)).toBe(HQ_BUILDING);
  });
});
