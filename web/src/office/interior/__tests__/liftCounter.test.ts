import { describe, expect, it } from "vitest";
import { clearHeight } from "../dimensions";
import { LEAF_H } from "../Lift";
import { cabinParts } from "../liftCabin";
import { counterArrow, counterMaterial, showCounter } from "../liftCounter";
import { liftFrame } from "../liftFrame";
import { plateFor } from "../specialFloors";

// The floor indicator is in-world geometry (depth-tested), mounted over the lift doors inside and
// out, not a DOM overlay drawn over everything.

describe("lift floor indicator", () => {
  it("shows an arrow only while riding", () => {
    expect(counterArrow(1, false)).toBe(0);
    expect(counterArrow(1, true)).toBe(1);
    expect(counterArrow(-3, true)).toBe(-1);
  });

  it("redraws only when the face changes", () => {
    expect(showCounter("default", 2, 0)).toBe(true);
    expect(showCounter("default", 2, 0)).toBe(false);
    expect(showCounter("default", 2, 1)).toBe(true);
    expect(showCounter("default", 3, 1)).toBe(true);
    expect(showCounter("halloween", 3, 1)).toBe(true);
  });

  it("uses a depth-tested material per theme", () => {
    for (const theme of ["default", "halloween"] as const) {
      const m = counterMaterial(theme);
      expect(m.depthTest).toBe(true);
      expect(m.depthWrite).toBe(true);
      expect(m.transparent).toBe(false);
      expect(counterMaterial(theme)).toBe(m);
    }
    expect(counterMaterial("default")).not.toBe(counterMaterial("halloween"));
  });

  it("mounts faces over the doors on both sides, clear of the architrave and under the ceiling, on every floor", () => {
    for (let level = 0; level <= 27; level++) {
      const f = liftFrame(level);
      const clear = clearHeight(level);
      const parts = cabinParts(plateFor(level), clear, LEAF_H, 0.08);
      const mounts = parts.counterMounts;
      for (const m of mounts) expect(m.w / m.h).toBeCloseTo(2, 9);
      const outside = mounts.filter((m) => m.facing === 1 && m.z > f.cabin.z1 && m.y > LEAF_H);
      const hall = mounts.filter((m) => m.facing === 1 && m.z > f.cabin.z1 && m.y < LEAF_H);
      const inside = mounts.filter((m) => m.facing === -1 && m.y > LEAF_H);
      expect(outside).toHaveLength(1);
      expect(inside).toHaveLength(1);
      expect(hall).toHaveLength(1);
      const [o] = outside;
      const [i] = inside;
      // Outside: in front of the cabin's front wall, over the doorway, under the recess bulkhead.
      expect(o.z).toBeGreaterThan(f.cabinFrontZ);
      expect(o.z).toBeLessThan(f.cabinFrontZ + 0.1);
      expect(o.y - o.h / 2).toBeGreaterThan(LEAF_H + 0.07);
      expect(o.y + o.h / 2).toBeLessThan(clear);
      expect(Math.abs(o.x) + o.w / 2).toBeLessThan(f.doorHalf);
      // Inside: on the front wall, facing the rider, under the cabin ceiling.
      expect(i.z).toBeLessThan(f.cabin.z1);
      expect(i.z).toBeGreaterThan(f.cabin.z1 - 0.1);
      expect(i.y - i.h / 2).toBeGreaterThan(LEAF_H + 0.07);
      expect(i.y + i.h / 2).toBeLessThan(parts.ceiling);
      // The hall station: at eye level beside the doorway, outside its frame and inside the recess.
      const [h] = hall;
      expect(h.y).toBeGreaterThan(1.2);
      expect(h.y).toBeLessThan(1.7);
      expect(h.x - h.w / 2).toBeGreaterThan(f.doorHalf + 0.08);
      expect(h.x + h.w / 2).toBeLessThan(f.recess.x1);
      expect(h.z).toBeGreaterThan(f.cabinFrontZ);
      expect(h.z).toBeLessThan(f.cabinFrontZ + 0.1);
      // Readable from the lift lobby: a quarter of a metre tall outside.
      expect(o.h).toBeGreaterThanOrEqual(0.2);
      // One face (two triangles) per mount, in a single draw.
      expect(parts.counter.getAttribute("position").count).toBe(mounts.length * 6);
    }
  });
});
