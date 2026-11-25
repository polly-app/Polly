// The title screen's helicopter: the pad's site is clear and flat, the flight keeps off the ground
// until it sets down on the pad (softly), the cameras stay above the ground, and the passenger's
// walk out keeps clear of the rotor's tail and the pad's edge.

import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { surfaceHeight } from "../../explore/walkable";
import { LOTS } from "../../world/city";
import { HELIPAD_AT, HELIPAD_RADIUS, helipadPath, helipadTop, nearHelipad } from "../../world/helipadSite";
import { groundHeight, nearestRoad, SIDEWALK } from "../../world/island";
import { CABIN, cabinToWorld, newPose, parkedPose } from "../../heli/heliState";
import { EXIT_TIME, exitCamera, exitHeli, exitRoute, FLYOVER_TIME, flyover, LANDING_TIME, landing, landingHeight, passenger, WALK_AT } from "../heliFilm";

const shot = () => ({ pos: new Vector3(), look: new Vector3() });
const times = (end: number, step = 1 / 30) => Array.from({ length: Math.floor(end / step) + 1 }, (_, i) => i * step);

describe("helipad site", () => {
  it("keeps clear of the roads and the towers' sites", () => {
    for (let a = 0; a < 64; a++) {
      const x = HELIPAD_AT.x + Math.cos((a / 64) * Math.PI * 2) * (HELIPAD_RADIUS + 1);
      const z = HELIPAD_AT.z + Math.sin((a / 64) * Math.PI * 2) * (HELIPAD_RADIUS + 1);
      const road = nearestRoad(x, z);
      expect(road.d).toBeGreaterThan(road.half + SIDEWALK + 2);
      for (const lot of LOTS) expect(Math.hypot(lot.x - x, lot.z - z)).toBeGreaterThan(lot.clear + 2);
    }
  });

  it("stands on graded, level ground, and feet stand on its top", () => {
    const g = groundHeight(HELIPAD_AT.x, HELIPAD_AT.z);
    for (const [dx, dz] of [[0, 0], [8, 0], [-8, 3], [2, -9]]) {
      // Within a few centimetres: toward the road the ground eases to the road's level under the slab.
      expect(Math.abs(groundHeight(HELIPAD_AT.x + dx, HELIPAD_AT.z + dz) - g)).toBeLessThan(0.1);
      expect(surfaceHeight(HELIPAD_AT.x + dx, HELIPAD_AT.z + dz)).toBeCloseTo(helipadTop(), 5);
    }
  });

  it("has a path that reaches the sidewalk, and trees keep off both", () => {
    const p = helipadPath();
    const end = nearestRoad(p.bx, p.bz);
    expect(end.d).toBeLessThan(end.half + SIDEWALK);
    const mid = { x: (p.ax + p.bx) / 2, z: (p.az + p.bz) / 2 };
    expect(surfaceHeight(mid.x, mid.z)).toBeGreaterThan(groundHeight(mid.x, mid.z) + 0.1);
    expect(nearHelipad(mid.x, mid.z)).toBe(true);
    expect(nearHelipad(HELIPAD_AT.x + 30, HELIPAD_AT.z + 30)).toBe(false);
  });
});

describe("the flight", () => {
  it("flies over the camera at the start of the flyover and comes down toward the pad", () => {
    const h = newPose();
    const cam = shot();
    flyover(0, h, cam);
    expect(h.y).toBeGreaterThan(cam.pos.y);
    const start = Math.hypot(h.x - HELIPAD_AT.x, h.z - HELIPAD_AT.z);
    flyover(FLYOVER_TIME, h, cam);
    const end = Math.hypot(h.x - HELIPAD_AT.x, h.z - HELIPAD_AT.z);
    expect(end).toBeLessThan(start - 150);
    expect(end).toBeGreaterThan(40);
    expect(h.y - helipadTop()).toBeGreaterThan(15);
  });

  it("stays well above the ground (and every camera above it too) until the landing", () => {
    const h = newPose();
    const cam = shot();
    for (const t of times(FLYOVER_TIME)) {
      flyover(t, h, cam);
      expect(h.y - groundHeight(h.x, h.z)).toBeGreaterThan(15);
      expect(cam.pos.y - groundHeight(cam.pos.x, cam.pos.z)).toBeGreaterThan(5);
    }
    for (const t of times(LANDING_TIME)) {
      landing(t, h, cam);
      expect(cam.pos.y).toBeGreaterThan(helipadTop() + 1);
    }
  });

  it("sets down on the pad with no drop: the last 30 cm come down under 0.8 m/s, and it ends on it", () => {
    const h = newPose();
    const cam = shot();
    let prev = landingHeight(0);
    const dt = 1 / 60;
    for (const t of times(LANDING_TIME, dt).slice(1)) {
      const y = landingHeight(t);
      expect(y).toBeGreaterThan(-0.05);
      if (y < 0.3) expect((prev - y) / dt).toBeLessThan(0.8);
      prev = y;
    }
    landing(LANDING_TIME, h, cam);
    const parked = parkedPose();
    expect(Math.hypot(h.x - parked.x, h.z - parked.z)).toBeLessThan(0.01);
    expect(Math.abs(h.y - parked.y)).toBeLessThan(0.01);
    expect(h.yaw).toBeCloseTo(parked.yaw, 3);
  });
});

describe("the exit", () => {
  it("opens the door before the passenger turns to it, and the rotor slows but keeps turning", () => {
    const h = newPose();
    exitHeli(0, h);
    expect(h.door).toBe(0);
    exitHeli(2.3, h);
    expect(h.door).toBe(1);
    exitHeli(EXIT_TIME, h);
    expect(h.rotor).toBeGreaterThan(0.3);
    expect(h.rotor).toBeLessThan(0.86);
  });

  it("puts the passenger in the seat, then on the sill, then on the pad", () => {
    const h = parkedPose();
    const p = { x: 0, y: 0, z: 0, yaw: 0, clip: "sit" as const } as ReturnType<typeof passenger>;
    passenger(0, h, p);
    const seat = cabinToWorld(h, CABIN.rearSeat.x, CABIN.rearSeat.y, CABIN.rearSeat.z);
    expect(p.clip).toBe("sit");
    expect(Math.hypot(p.x - seat.x, p.z - seat.z)).toBeLessThan(1e-6);
    passenger(WALK_AT - 1e-3, h, p);
    expect(p.clip).toBe("idle");
    expect(p.y - helipadTop()).toBeLessThan(0.01);
    // Facing out of the door, to the helicopter's left.
    expect(Math.cos(p.yaw - (h.yaw + Math.PI / 2))).toBeGreaterThan(0.999);
  });

  it("walks out ahead of the tail, clear of the fuselage, and off past the camera", () => {
    const h = parkedPose();
    const route = exitRoute(h);
    // In the helicopter's frame, every point along the walk is out to its left and none behind the mast.
    const c = Math.cos(h.yaw);
    const s = Math.sin(h.yaw);
    for (let i = 1; i < route.length; i++) {
      for (let k = 0; k <= 20; k++) {
        const x = route[i - 1].x + ((route[i].x - route[i - 1].x) * k) / 20;
        const z = route[i - 1].z + ((route[i].z - route[i - 1].z) * k) / 20;
        const lx = c * (x - h.x) - s * (z - h.z);
        const lz = s * (x - h.x) + c * (z - h.z);
        expect(lx).toBeGreaterThan(1.5);
        expect(lz).toBeGreaterThan(0.5);
      }
    }
    const end = route[route.length - 1];
    const cam = shot();
    exitCamera(EXIT_TIME, h, { x: end.x, y: h.y, z: end.z }, cam);
    expect(Math.hypot(cam.pos.x - h.x, cam.pos.z - h.z)).toBeGreaterThan(5.2);
  });
});
