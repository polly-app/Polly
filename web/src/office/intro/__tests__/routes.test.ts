// The title screen's walks stay clear of walls and furniture: every point along each route (every
// 10 cm) is walkable on its floor, with the usual body clearance.

import { describe, expect, it } from "vitest";
import { HQ_SEED_DEFAULT } from "../../interior/dimensions";
import { isInteriorWalkable } from "../../interior/interiorWalkable";
import { CEO_LEVEL } from "../../interior/specialFloors";
import { ceoRoute, LOBBY_ROUTE, type Point } from "../routes";

function blocked(route: readonly Point[], level: number): Point[] {
  const out: Point[] = [];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1);
    for (let k = 0; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      if (!isInteriorWalkable(x, z, level, HQ_SEED_DEFAULT)) out.push({ x: +x.toFixed(2), z: +z.toFixed(2) });
    }
  }
  return out;
}

describe("title screen routes", () => {
  it("the lobby walk is clear", () => {
    expect(blocked(LOBBY_ROUTE, 0)).toEqual([]);
  });
  it("the top-floor walk goes round the furniture", () => {
    expect(blocked(ceoRoute(), CEO_LEVEL)).toEqual([]);
  });
  it("a straight line from the lift to the desk would hit the sitting group (the check sees it)", () => {
    const start = ceoRoute()[0];
    expect(blocked([start, { x: 0, z: 3.5 }], CEO_LEVEL).length).toBeGreaterThan(0);
  });
});
