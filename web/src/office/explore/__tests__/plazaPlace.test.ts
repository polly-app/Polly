import { describe, expect, it } from "vitest";
import { LOTS, lotPoint } from "../../world/city";
import { PLAZA_HEIGHT, PLAZA_RADIUS } from "../../world/island";
import { findSpawn, isWalkable, PLAZA_PLACE_DISTANCE, plazaPlace, surfaceHeight } from "../walkable";

describe("the plaza as a place", () => {
  it("is out on the paving straight in front of the HQ's doors, facing the HQ", () => {
    const hq = LOTS[0];
    const p = plazaPlace();
    const [ax, az] = lotPoint(hq, 0, PLAZA_PLACE_DISTANCE);
    expect(Math.hypot(p.x - ax, p.z - az)).toBeLessThan(0.01);
    expect(Math.hypot(p.x, p.z)).toBeLessThan(PLAZA_RADIUS);
    expect(isWalkable(p.x, p.z)).toBe(true);
    expect(Math.abs(surfaceHeight(p.x, p.z) - PLAZA_HEIGHT)).toBeLessThanOrEqual(0.5);
    // On the same side of the HQ as the doors (the spawn point), and turned toward the HQ.
    const spawn = findSpawn();
    expect((p.x - hq.x) * (spawn.x - hq.x) + (p.z - hq.z) * (spawn.z - hq.z)).toBeGreaterThan(0);
    const toHq = Math.atan2(hq.x - p.x, hq.z - p.z);
    expect(Math.abs(Math.atan2(Math.sin(p.yaw - toHq), Math.cos(p.yaw - toHq)))).toBeLessThan(1e-6);
  });
});
