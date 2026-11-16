import { describe, expect, it } from "vitest";
import { HQ_PLAZA, LOTS, lotPoint } from "../city";
import { findSpawn } from "../../explore/walkable";
import { PLAZA_RADIUS } from "../island";
import { corners, inBed, inZone, itemInZone, overlaps, plazaLayout } from "../plaza/layout";

const hq = LOTS[0];

describe("HQ plaza layout", () => {
  it("is the same on every build", () => {
    expect(plazaLayout(hq)).toEqual(plazaLayout(hq));
    expect(plazaLayout(hq)).toEqual(HQ_PLAZA);
  });

  it("keeps everything solid out of the door, the main path, the ring path, the spurs and the avenue mouths", () => {
    const offenders = HQ_PLAZA.items.flatMap((it) => HQ_PLAZA.clear.filter((z) => itemInZone(it, z)).map((z) => `${it.kind} at (${it.x.toFixed(1)}, ${it.z.toFixed(1)}) in ${z.name}`));
    expect(offenders).toEqual([]);
    // Beds are solid too (their kerbs block the walker).
    for (const b of HQ_PLAZA.beds) {
      const samples: [number, number][] = [];
      if (b.shape === "rect") {
        for (let x = b.x0; x <= b.x1; x += 0.5) for (let z = b.z0; z <= b.z1; z += 0.5) samples.push([x, z]);
      } else {
        for (let r = b.r0; r <= b.r1; r += 0.4) for (let a = b.a0; a <= b.a1; a += 0.01) samples.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      for (const zone of HQ_PLAZA.clear) expect(samples.filter(([x, z]) => inZone(zone, x, z)).length, `bed in ${zone.name}`).toBe(0);
    }
  });

  it("never puts two things in the same place", () => {
    const { items, beds } = HQ_PLAZA;
    const clashes: string[] = [];
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++)
        if (overlaps(items[i], items[j])) clashes.push(`${items[i].kind} (${items[i].x.toFixed(1)}, ${items[i].z.toFixed(1)}) / ${items[j].kind} (${items[j].x.toFixed(1)}, ${items[j].z.toFixed(1)})`);
    expect(clashes).toEqual([]);
    for (const it of items) for (const b of beds) expect([it.x, it.z, ...corners(it).flat()].length && corners(it).some(([x, z]) => inBed(b, x, z)), `${it.kind} in a bed`).toBe(false);
  });

  it("stays on the plaza disc and plants only in beds", () => {
    for (const it of HQ_PLAZA.items) for (const [x, z] of corners(it)) expect(Math.hypot(x, z)).toBeLessThan(PLAZA_RADIUS);
    // Plants in the inner beds and the main-path beds (planters add their own through the kit).
    for (const p of HQ_PLAZA.plants) expect(HQ_PLAZA.beds.some((b) => inBed(b, p.x, p.z))).toBe(true);
    expect(HQ_PLAZA.plants.length).toBeGreaterThan(150);
  });

  it("has the pieces the plaza needs", () => {
    const count = (k: string) => HQ_PLAZA.items.filter((it) => it.kind === k).length;
    expect(count("bench")).toBeGreaterThanOrEqual(14);
    expect(count("lamp")).toBeGreaterThanOrEqual(10);
    expect(count("fountain")).toBe(1);
    expect(count("flag")).toBe(6);
    expect(count("pot")).toBe(4);
    expect(count("bikeRack")).toBe(2);
    expect(count("bin")).toBeGreaterThanOrEqual(4);
    expect(HQ_PLAZA.beds.length).toBeGreaterThanOrEqual(6);
    // The fountain stands off the door's axis.
    const fountain = HQ_PLAZA.items.find((it) => it.kind === "fountain")!;
    expect(Math.abs(fountain.x) - fountain.hx).toBeGreaterThan(8);
  });

  it("leaves the spawn point on open paving in front of the door", () => {
    const spawn = findSpawn();
    const [sx, sz] = lotPoint(hq, HQ_PLAZA.spawn[0], HQ_PLAZA.spawn[1]);
    expect(Math.hypot(spawn.x - sx, spawn.z - sz)).toBeLessThan(0.01);
    for (const it of HQ_PLAZA.items) expect(Math.hypot(it.x - HQ_PLAZA.spawn[0], it.z - HQ_PLAZA.spawn[1])).toBeGreaterThan(2.5 + Math.max(it.hx, it.hz) - 0.01);
  });
});
