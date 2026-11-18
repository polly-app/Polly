import { describe, expect, it } from "vitest";
import { tt } from "../../../shared/net/games";
import { floorY } from "../../interior/dimensions";
import { HQ, localToWorld } from "../../interior/hqFrame";
import { specialLayout } from "../../interior/specialLayout";
import { FURNITURE_SIZE } from "../../interior/furniture";

// The shared table placement (games/tableTennis/place.ts) is plain numbers so the Worker can use
// it; these tests keep it in step with the HQ layout.
describe("the table's place in the HQ", () => {
  const table = specialLayout(tt.TABLE_SPACE.level as Parameters<typeof specialLayout>[0]).furniture.find((f) => f.type === "gameTable" && f.cell === "gameRoom");

  it("matches the game room's table on the Amenity floor", () => {
    expect(table).toBeDefined();
    expect(table!.x).toBe(tt.TABLE_PLACE.hqX);
    expect(table!.z).toBe(tt.TABLE_PLACE.hqZ);
    expect(table!.rot % 2).toBe(0); // long side along HQ x, as the table frame assumes
    expect(FURNITURE_SIZE.gameTable.w).toBe(tt.TABLE_L);
    expect(FURNITURE_SIZE.gameTable.d).toBe(tt.TABLE_W);
    expect(FURNITURE_SIZE.gameTable.h).toBeCloseTo(tt.TABLE_Y + tt.NET_H, 9);
  });

  it("matches the HQ lot and the floor height", () => {
    expect([HQ.x, HQ.z, HQ.ry]).toEqual([tt.TABLE_PLACE.lotX, tt.TABLE_PLACE.lotZ, tt.TABLE_PLACE.lotRy]);
    expect(floorY(tt.TABLE_SPACE.level, HQ.baseY)).toBeCloseTo(tt.TABLE_PLACE.floorY, 9);
    const [wx, wz] = localToWorld(tt.TABLE_PLACE.hqX + 1, 0.5);
    const [x, , z] = tt.tableToWorld(1, 0, 0.5);
    expect(x).toBeCloseTo(wx, 9);
    expect(z).toBeCloseTo(wz, 9);
  });

  it("round-trips between the table frame and the world", () => {
    const w = tt.tableToWorld(-1.3, 0.9, 0.4);
    const back = tt.worldToTable(...w);
    back.forEach((v, i) => expect(v).toBeCloseTo([-1.3, 0.9, 0.4][i], 9));
  });

  it("stands each player behind their end, facing the table", () => {
    for (const seat of [0, 1] as const) {
      const st = tt.standPoint(seat);
      const [x, , z] = tt.worldToTable(st.x, st.y, st.z);
      expect(Math.abs(x)).toBeCloseTo(tt.TABLE_HALF_L + tt.STAND_BEHIND, 9);
      expect(Math.sign(x)).toBe(-tt.facing(seat));
      expect(z).toBeCloseTo(0, 9);
      // Facing (sin yaw, cos yaw) points at the table centre.
      const c = tt.tableToWorld(0, 0, 0);
      const dir = [c[0] - st.x, c[2] - st.z];
      const l = Math.hypot(dir[0], dir[1]);
      expect(Math.sin(st.yaw)).toBeCloseTo(dir[0] / l, 9);
      expect(Math.cos(st.yaw)).toBeCloseTo(dir[1] / l, 9);
    }
  });
});
