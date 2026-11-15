import { describe, expect, it } from "vitest";
import { blockerBox, interiorObstaclesLocal, interiorWallSegments, toWorld } from "../interiorObstacles";
import { contactWith } from "../slide";
import { ENTRANCE_CORRIDOR } from "../../interior/dimensions";
import { localToWorld } from "../../interior/hqFrame";
import { layoutFor } from "../../interior/layouts";
import type { Blocker } from "../../interior/types";

const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;

describe("interior obstacles", () => {
  it("outlines the lobby with a gap in the front wall where the entrance corridor runs out", () => {
    const segs = interiorWallSegments(layoutFor(0, 0));
    const front = segs.filter(([, az, , bz]) => near(az, 16.9) && near(bz, 16.9));
    // The +z face is split in two, either side of the corridor (x = +-2.4).
    expect(front).toHaveLength(2);
    for (const [ax, , bx] of front) expect(Math.min(Math.abs(ax), Math.abs(bx))).toBeCloseTo(ENTRANCE_CORRIDOR.x1, 4);
    // The corridor's sides run from the wall line out to its end, and its far end is closed.
    const sides = segs.filter(([ax, , bx]) => near(Math.abs(ax), 2.4) && near(ax, bx));
    expect(sides).toHaveLength(2);
    for (const [, az, , bz] of sides) {
      expect(Math.min(az, bz)).toBeCloseTo(16.9, 4);
      expect(Math.max(az, bz)).toBeCloseTo(ENTRANCE_CORRIDOR.z1, 4);
    }
    expect(segs.some(([, az, , bz]) => near(az, ENTRANCE_CORRIDOR.z1) && near(bz, ENTRANCE_CORRIDOR.z1))).toBe(true);
    // Nothing of the corridor's inner end (z = 16) survives: it lies inside the lobby.
    expect(segs.some(([, az, , bz]) => near(az, 16) && near(bz, 16))).toBe(false);
  });

  it("closes office floors with the eight octagon faces", () => {
    expect(interiorWallSegments(layoutFor(5, 12))).toHaveLength(8);
    expect(interiorWallSegments(layoutFor(27, 0))).toHaveLength(8);
  });

  it("turns a blocker with an angle about its rect centre (three.js rotation.y)", () => {
    const b: Blocker & { angle: number } = { rect: { x0: -1, z0: -0.25, x1: 1, z1: 0.25 }, height: 1, kind: "furniture", angle: Math.PI / 2 };
    const box = blockerBox(b);
    expect(box).toEqual({ cx: 0, cz: 0, hx: 1, hz: 0.25, yaw: Math.PI / 2 });
    // Turned a quarter: the long side now runs along z.
    const o = { kind: "box" as const, box };
    expect(contactWith(o, 0, 0.9).d).toBeLessThan(0);
    expect(contactWith(o, 0.9, 0).d).toBeCloseTo(0.65, 6);
  });

  it("moves obstacles into world space with the HQ frame", () => {
    const layout = layoutFor(3, 7);
    const local = interiorObstaclesLocal(layout);
    const b = local.find((o) => o.kind === "box")!;
    if (b.kind !== "box") throw new Error("no box");
    const w = toWorld(b);
    if (w.kind !== "box") throw new Error("no box");
    const [cx, cz] = localToWorld(b.box.cx, b.box.cz);
    expect(w.box.cx).toBeCloseTo(cx, 9);
    expect(w.box.cz).toBeCloseTo(cz, 9);
    // A point just off a local face is just off the same face in world space.
    const [px, pz] = localToWorld(b.box.cx + b.box.hx + 0.05, b.box.cz);
    expect(contactWith(w, px, pz).d).toBeCloseTo(0.05, 6);
  });
});
