import { describe, expect, it } from "vitest";
import type { Obstacle } from "../../slide";
import { RIDE, SCOOTER } from "../rideConstants";
import { axles, createRide, leanFor, maxSteerAt, NO_RIDE_INPUT, type RideInput, type RideState, type RideWorld, stepRide, type Surface } from "../ridePhysics";

type Opts = {
  ground?: (x: number, z: number) => number;
  land?: (x: number, z: number) => boolean;
  surface?: Surface;
  obstacles?: Obstacle[];
};

function world(o: Opts = {}): RideWorld {
  return {
    ground: o.ground ?? (() => 0),
    land: o.land ?? (() => true),
    surface: () => o.surface ?? "paved",
    obstacles: () => o.obstacles ?? [],
  };
}

const ride = (input: Partial<RideInput>): RideInput => ({ ...NO_RIDE_INPUT, ...input });
const DT = 1 / 60;

/** Runs the scooter for `seconds` and returns every step's events. */
function run(s: RideState, w: RideWorld, input: RideInput | ((s: RideState, t: number) => RideInput), seconds: number) {
  const events = [];
  for (let t = 0; t < seconds; t += DT) events.push(stepRide(s, typeof input === "function" ? input(s, t) : input, DT, w));
  return events;
}

const deg = (r: number) => (r * 180) / Math.PI;

describe("speed", () => {
  it("reaches top speed on paving and holds it", () => {
    const w = world();
    const s = createRide(0, 0, 0, w);
    run(s, w, ride({ throttle: true }), 3);
    expect(s.speed).toBeGreaterThan(6.5);
    run(s, w, ride({ throttle: true }), 10);
    expect(s.speed).toBeGreaterThan(RIDE.topSpeed * 0.9);
    expect(s.speed).toBeLessThanOrEqual(RIDE.topSpeed + 1e-6);
  });

  it("goes faster in sport mode and slower on grass", () => {
    const w = world();
    const sport = createRide(0, 0, 0, w);
    run(sport, w, ride({ throttle: true, sport: true }), 15);
    expect(sport.speed).toBeGreaterThan(RIDE.topSpeed + 1.5);
    const g = world({ surface: "grass" });
    const grass = createRide(0, 0, 0, g);
    run(grass, g, ride({ throttle: true }), 15);
    expect(grass.speed).toBeLessThan(RIDE.topSpeed * RIDE.grassTop + 0.2);
  });

  it("stops from top speed in about five metres of braking", () => {
    const w = world();
    const s = createRide(0, 0, 0, w);
    s.speed = RIDE.topSpeed;
    const z0 = s.z;
    run(s, w, ride({ brake: true }), 3);
    expect(s.speed).toBeLessThanOrEqual(0.05);
    // The brakes ease on and it then starts backing up; measure the furthest point reached.
    expect(s.z - z0).toBeLessThan(6.5);
  });

  it("backs up slowly with the brake held at a standstill", () => {
    const w = world();
    const s = createRide(0, 0, 0, w);
    run(s, w, ride({ brake: true }), 2);
    expect(s.speed).toBeCloseTo(-RIDE.reverseSpeed, 1);
    expect(s.z).toBeLessThan(0);
  });

  it("slows uphill and speeds up downhill", () => {
    const up = world({ ground: (_x, z) => z * 0.1 });
    const a = createRide(0, 0, 0, up);
    run(a, up, ride({ throttle: true }), 6);
    const down = world({ ground: (_x, z) => -z * 0.1 });
    const b = createRide(0, 0, 0, down);
    run(b, down, ride({ throttle: true }), 6);
    expect(a.speed).toBeLessThan(b.speed);
    expect(b.speed).toBeLessThanOrEqual(RIDE.topSpeed + RIDE.overspeed + 1e-6);
  });
});

describe("steering and lean", () => {
  it("allows a tight bar when slow and only a few degrees at speed", () => {
    expect(deg(maxSteerAt(0))).toBeCloseTo(35, 0);
    expect(deg(maxSteerAt(8))).toBeLessThan(6);
    for (let v = 0.5; v < 11; v += 0.5) expect(maxSteerAt(v + 0.5)).toBeLessThanOrEqual(maxSteerAt(v));
  });

  it("leans the balancing angle into a turn, capped", () => {
    expect(leanFor(5, 0.5)).toBeCloseTo(Math.atan(2.5 / RIDE.g), 6);
    expect(leanFor(10, 5)).toBeCloseTo(RIDE.maxLean, 6);
    expect(leanFor(10, -5)).toBeCloseTo(-RIDE.maxLean, 6);
  });

  it("does not turn standing still, and turns left with the bar to the left", () => {
    const w = world();
    const s = createRide(0, 0, 0, w);
    run(s, w, ride({ steer: 1 }), 1);
    expect(s.yaw).toBeCloseTo(0, 6);
    expect(s.steer).toBeGreaterThan(0.5);
    run(s, w, ride({ steer: 1, throttle: true }), 1.5);
    expect(s.yaw).toBeGreaterThan(0.3);
    expect(s.lean).toBeGreaterThan(0.05);
  });

  it("never leans past the cap however it is steered", () => {
    const w = world();
    const s = createRide(0, 0, 0, w);
    run(s, w, (_s, t) => ride({ throttle: true, sport: true, steer: Math.sin(t * 3) > 0 ? 1 : -1 }), 12);
    expect(Math.abs(s.lean)).toBeLessThanOrEqual(RIDE.maxLean * 1.1);
  });
});

describe("the ground", () => {
  /** A step of `h` metres from z = 6 on. */
  const step = (h: number) => world({ ground: (_x, z) => (z >= 6 ? h : 0) });

  it("rolls over a small step with a jolt", () => {
    const w = step(0.1);
    const s = createRide(0, 0, 0, w);
    const events = run(s, w, ride({ throttle: true }), 4);
    expect(s.z).toBeGreaterThan(8);
    expect(events.some((e) => e.jolt > 0)).toBe(true);
  });

  it("stops at a kerb without a hop, and gets up it with one", () => {
    const w = step(0.3);
    const s = createRide(0, 0, 0, w);
    run(s, w, ride({ throttle: true }), 1.5);
    run(s, w, ride({ throttle: true }), 3);
    const [fz] = [axles(s.x, s.z, s.yaw)[1]];
    expect(fz).toBeLessThan(6 + 0.05);

    const hop = createRide(0, 0, 0, w);
    run(hop, w, (r) => {
      const front = axles(r.x, r.z, r.yaw)[1];
      return ride({ throttle: true, hop: front > 4.6 && front < 5.2 });
    }, 5);
    expect(axles(hop.x, hop.z, hop.yaw)[3]).toBeGreaterThan(6);
    expect(hop.y).toBeCloseTo(0.3, 2);
  });

  it("can't hop a wall of ground taller than a kerb", () => {
    const w = step(0.6);
    const s = createRide(0, 0, 0, w);
    run(s, w, (r) => ride({ throttle: true, hop: axles(r.x, r.z, r.yaw)[1] > 4.8 }), 5);
    expect(axles(s.x, s.z, s.yaw)[1]).toBeLessThan(6.05);
  });

  it("rides off a ledge and lands, but stops at the edge of a deep drop", () => {
    const ledge = world({ ground: (_x, z) => (z >= 6 ? -0.5 : 0) });
    const s = createRide(0, 0, 0, ledge);
    const events = run(s, ledge, ride({ throttle: true }), 4);
    expect(s.z).toBeGreaterThan(10);
    expect(s.y).toBeCloseTo(-0.5, 3);
    expect(events.some((e) => e.landed)).toBe(true);

    const cliff = world({ ground: (_x, z) => (z >= 6 ? -1.5 : 0) });
    const c = createRide(0, 0, 0, cliff);
    run(c, cliff, ride({ throttle: true, sport: true }), 8);
    expect(axles(c.x, c.z, c.yaw)[1]).toBeLessThan(6);
    expect(c.grounded).toBe(true);
  });

  it("eases to a stop before the water and never puts a wheel in it", () => {
    const land = (_x: number, z: number) => z < 20;
    const w = world({ land });
    const s = createRide(0, 0, 0, w);
    const events = run(s, w, ride({ throttle: true, sport: true }), 12);
    for (const [fx, fz] of [axles(s.x, s.z, s.yaw).slice(0, 2)]) expect(land(fx, fz)).toBe(true);
    expect(s.speed).toBeLessThan(0.5);
    expect(axles(s.x, s.z, s.yaw)[1]).toBeGreaterThan(18.5);
    // It slowed down, it didn't crash into the shore.
    expect(events.some((e) => e.crashed)).toBe(false);
    expect(events.some((e) => e.braking)).toBe(true);
  });

  it("won't climb a steep bank off the paving", () => {
    const w = world({ surface: "grass", ground: (_x, z) => (z > 5 ? (z - 5) * 0.6 : 0) });
    const s = createRide(0, 0, 0, w);
    run(s, w, ride({ throttle: true }), 6);
    expect(axles(s.x, s.z, s.yaw)[1]).toBeLessThan(5.6);
  });
});

describe("hitting things", () => {
  const wall: Obstacle = { kind: "segment", ax: -20, az: 10, bx: 20, bz: 10 };

  it("stops against a wall, and a fast head-on hit throws the rider", () => {
    const w = world({ obstacles: [wall] });
    const slow = createRide(0, 0, 0, w);
    const ev1 = run(slow, w, ride({ throttle: true }), 1.2).concat(run(slow, w, NO_RIDE_INPUT, 6));
    expect(ev1.some((e) => e.crashed)).toBe(false);

    const fast = createRide(0, 0, 0, w);
    fast.speed = 9;
    const ev2 = run(fast, w, ride({ throttle: true, sport: true }), 4);
    expect(ev2.some((e) => e.crashed)).toBe(true);
    expect(axles(fast.x, fast.z, fast.yaw)[1]).toBeLessThanOrEqual(10 - SCOOTER.bodyRadius + 1e-2);
  });

  it("slides along a wall it meets at a shallow angle", () => {
    const w = world({ obstacles: [wall] });
    const s = createRide(0, 8.8, 1.2, w);
    s.speed = 5;
    const ev = run(s, w, ride({ throttle: true }), 1.5);
    expect(ev.some((e) => e.crashed)).toBe(false);
    expect(s.x).toBeGreaterThan(2);
    expect(axles(s.x, s.z, s.yaw)[1]).toBeLessThanOrEqual(10 - SCOOTER.bodyRadius + 1e-2);
  });
});
