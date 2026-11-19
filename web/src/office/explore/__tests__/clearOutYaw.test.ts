// The fly-out to world view picks a clear way out: behind the player when it can, else the
// nearest clear way round (a player with their back to the HQ must not end up against its glass).

import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { clearOutYaw, wrapAngle } from "../followCamera";

const FROM = new Vector3(0, 1.6, 0);
const PITCH = 0.73;
const DIST = 85;

/** A wall filling the yaws within `half` of `centre` (the direction the camera would move). */
function wallAt(centre: number, half: number, room = 6) {
  return (_from: Vector3, d: Vector3, max: number) => {
    // backDirection(yaw) points along (-sin yaw, ., -cos yaw): recover the yaw it was built from.
    const yaw = Math.atan2(-d.x, -d.z);
    return Math.abs(wrapAngle(yaw - centre)) <= half ? room : max;
  };
}

describe("clearOutYaw", () => {
  it("keeps the yaw when the way behind is clear", () => {
    expect(clearOutYaw(FROM, 0.4, PITCH, DIST, () => DIST)).toBeCloseTo(0.4);
  });

  it("turns to the nearest clear way when a tower is behind", () => {
    const yaw = 1;
    const out = clearOutYaw(FROM, yaw, PITCH, DIST, wallAt(yaw, 0.6));
    const turn = Math.abs(wrapAngle(out - yaw));
    expect(turn).toBeGreaterThan(0.6);
    expect(turn).toBeLessThan(0.6 + Math.PI / 12 + 1e-6);
  });

  it("takes the way with the most room when nothing is fully clear", () => {
    const clear = (_f: Vector3, d: Vector3) => {
      const yaw = Math.atan2(-d.x, -d.z);
      return Math.abs(wrapAngle(yaw - Math.PI)) < 0.01 ? 40 : 5;
    };
    expect(Math.abs(wrapAngle(clearOutYaw(FROM, 0, PITCH, DIST, clear) - Math.PI))).toBeLessThan(0.01);
  });
});
