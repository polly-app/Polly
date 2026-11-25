import { afterEach, describe, expect, it } from "vitest";
import { interiorCameraWorld, raftsOf } from "../interiorCamera";
import { departmentBuilding, towerHasInterior, type Building } from "../../interior/building";
import { floorY } from "../../interior/dimensions";
import { frameLot, localToWorld } from "../../interior/hqFrame";
import { interiorCast } from "../../interior/interiorRay";
import { interiorStore } from "../../interior/interiorStore";
import { layoutFor } from "../../interior/layouts";
import { clearHeight } from "../../interior/shell";
import { RAFT_UNDERSIDE } from "../../interior/shellFinish";
import { LOTS } from "../../world/city";

afterEach(() => interiorStore.reset());

const towers: Building[] = LOTS.slice(1)
  .map((lot, i) => (towerHasInterior(lot) ? departmentBuilding(`plot-tower-${i + 1}`, lot, { id: `d${i}`, name: "Studio" }, null) : null))
  .filter((b): b is Building => b !== null);

describe("the follow camera under the ceiling rafts", () => {
  it("stops a ray at a hung piece's underside, and passes beside it to the ceiling", () => {
    const layout = layoutFor(1, 1000);
    const height = clearHeight(1);
    const hung = [{ rect: { x0: -1, z0: -1, x1: 1, z1: 1 }, y0: height - 0.3 }];
    // Straight up from under it: the underside.
    expect(interiorCast(layout, 0, 1.6, 0, 0, 1, 0, 10, hung)).toBeCloseTo(height - 0.3 - 1.6, 5);
    expect(interiorCast(layout, 0, 1.6, 0, 0, 1, 0, 10)).toBeCloseTo(height - 1.6, 5);
    // Up beside it: the ceiling.
    expect(interiorCast(layout, 1.5, 1.6, 0, 0, 1, 0, 10, hung)).toBeCloseTo(height - 1.6, 5);
    // Into its side from level with it.
    expect(interiorCast(layout, -3, height - 0.1, 0, 1, 0, 0, 10, hung)).toBeCloseTo(2, 5);
  });

  it("keeps the camera below a studio floor's raft in every tower", () => {
    for (const b of towers) {
      interiorStore.reset();
      interiorStore.setBuilding(b);
      for (let level = 1; level <= b.maxLevel; level++) {
        const layout = layoutFor(level, 1000);
        const rafts = raftsOf(layout);
        expect(rafts.length, `${b.id} level ${level}`).toBeGreaterThan(0);
        const height = clearHeight(level);
        for (const r of rafts) expect(r.y0).toBeCloseTo(height - RAFT_UNDERSIDE, 5);
        // From a head under the front of the raft, looking back and up as the follow camera does
        // (the studio's tall ceiling takes the ray most of the raft's depth): the camera's ray ends
        // at the raft's underside, not at the ceiling above it.
        const world = interiorCameraWorld(level, 1000);
        const lot = frameLot();
        const floor = floorY(level, lot.baseY);
        const [hx, hz] = localToWorld(0.5, 3.0);
        const head = 1.6;
        const d = { x: 0, y: Math.sin(0.5), z: -Math.cos(0.5) };
        const [wx, wz] = localToWorld(0.5, 3.0 - 1);
        const dirX = wx - hx;
        const dirZ = wz - hz;
        const len = Math.hypot(dirX, dirZ);
        const ux = (dirX / len) * Math.cos(0.5);
        const uz = (dirZ / len) * Math.cos(0.5);
        const t = world.cast(hx, floor + head, hz, ux, d.y, uz, 10);
        expect(floor + head + d.y * t, `${b.id} level ${level}`).toBeLessThanOrEqual(floor + height - RAFT_UNDERSIDE + 1e-6);
        expect(head + d.y * t).toBeCloseTo(height - RAFT_UNDERSIDE, 4);
      }
    }
  });

  it("does the same under the HQ's office rafts", () => {
    const layout = layoutFor(5, 1000);
    const rafts = raftsOf(layout);
    expect(rafts.length).toBeGreaterThan(0);
    expect(rafts[0].y0).toBeCloseTo(clearHeight(5) - RAFT_UNDERSIDE, 5);
  });
});
