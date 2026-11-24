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

  it("picks up quickly: most of top speed in about two seconds", () => {
    const w = world();
    const s = createRide(0, 0, 0, w);
    run(s, w, ride({ throttle: true }), 2);
    expect(s.speed).toBeGreaterThan(RIDE.topSpeed * 0.85);
  });

  it("stops from top speed in about seven metres of braking", () => {
    const w = world();
    const s = createRide(0, 0, 0, w);
    s.speed = RIDE.topSpeed;
    const z0 = s.z;
    run(s, w, ride({ brake: true }), 3);
    expect(s.speed).toBeLessThanOrEqual(0.05);
    // The brakes ease on and it then starts backing up; measure the furthest point reached.
    expect(s.z - z0).toBeLessThan(8);
  });

  it("drives straight out of backing up when the throttle goes back on, with no wait", () => {
    const w = world();
    const s = createRide(0, 0, 0, w);
    run(s, w, ride({ brake: true }), 2);
    expect(s.speed).toBeLessThan(-1.5);
    run(s, w, ride({ throttle: true }), 0.3);
    expect(s.speed).toBeGreaterThan(0);
    run(s, w, ride({ throttle: true }), 0.5);
    expect(s.speed).toBeGreaterThan(3);
  });

  it("lets the brakes off at once when the throttle comes back", () => {
    const w = world();
    const s = createRide(0, 0, 0, w);
    s.speed = 6;
    run(s, w, ride({ brake: true }), 0.3);
    const slowed = s.speed;
    run(s, w, ride({ throttle: true }), 0.1);
    expect(s.speed).toBeGreaterThan(slowed);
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
  /** The tightest turn's radius at this speed, m. */
  const radiusAt = (v: number) => 0.9 / Math.tan(maxSteerAt(v));

  it("turns tighter the slower it goes: full lock when slow, opening up with speed", () => {
    expect(deg(maxSteerAt(0))).toBeCloseTo(55, 0);
    expect(deg(maxSteerAt(1.5))).toBeCloseTo(55, 0);
    expect(radiusAt(1)).toBeLessThan(0.7);
    expect(radiusAt(3)).toBeLessThan(1.3);
    expect(radiusAt(5)).toBeLessThan(3);
    expect(radiusAt(RIDE.topSpeed)).toBeGreaterThan(6);
    expect(radiusAt(RIDE.topSpeed)).toBeLessThan(10);
    expect(radiusAt(RIDE.sportSpeed)).toBeLessThan(15);
    for (let v = 0.5; v < RIDE.sportSpeed; v += 0.5) expect(maxSteerAt(v + 0.5)).toBeLessThanOrEqual(maxSteerAt(v));
  });

  it("leans with the turn's pull and levels off at the cap", () => {
    expect(leanFor(5, 0)).toBe(0);
    expect(Math.abs(leanFor(5, 0.5))).toBeLessThan(RIDE.maxLean * 0.3);
    expect(leanFor(5, 0.5)).toBeGreaterThan(0);
    expect(leanFor(15, 5)).toBeCloseTo(RIDE.maxLean, 3);
    expect(leanFor(15, -5)).toBeCloseTo(-RIDE.maxLean, 3);
    expect(leanFor(15, 5)).toBeLessThanOrEqual(RIDE.maxLean);
  });

  it("turns round in a few metres at a jog, and in a street's width at top speed", () => {
    const w = world();
    for (const [v, most] of [[4, 4.5], [RIDE.topSpeed, 20]] as const) {
      const s = createRide(0, 0, 0, w);
      s.speed = v;
      // Hold the speed steady and turn hard until heading back the way it came.
      let maxX = 0;
      run(s, w, (r) => {
        maxX = Math.max(maxX, Math.abs(r.x));
        return ride({ throttle: r.speed < v, brake: r.speed > v + 0.3, steer: Math.abs(r.yaw) < Math.PI * 0.98 ? 1 : 0 });
      }, 6);
      expect(maxX).toBeLessThan(most);
    }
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

  it("leans gently in a full-lock turn at top speed, as a stand-up scooter does", () => {
    const w = world();
    const s = createRide(0, 0, 0, w);
    run(s, w, ride({ throttle: true }), 4);
    let most = 0;
    run(s, w, (r) => {
      most = Math.max(most, Math.abs(r.lean));
      return ride({ throttle: true, steer: 1 });
    }, 4);
    expect(most).toBeGreaterThan(0.15);
    expect(most).toBeLessThan((13 * Math.PI) / 180);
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

  it("rolls up a road edge (0.2 m) without a hop, losing some speed to the knock", () => {
    const w = step(0.2);
    const s = createRide(0, 0, 0, w);
    let before = 0;
    let after = Infinity;
    run(s, w, (r) => {
      const rear = axles(r.x, r.z, r.yaw)[3];
      if (rear < 5.9) before = r.speed;
      else after = Math.min(after, r.speed);
      return ride({ throttle: true });
    }, 4);
    expect(axles(s.x, s.z, s.yaw)[3]).toBeGreaterThan(6.5);
    expect(s.y).toBeCloseTo(0.2, 3);
    expect(after).toBeLessThan(before * 0.95);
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

  it("steers away from the water it stopped at, either way, and never wets a wheel", () => {
    const land = (_x: number, z: number) => z < 10;
    const w = world({ land, surface: "sand" });
    for (const yaw of [0, 0.6, -0.6]) {
      const s = createRide(0, 0, yaw, w);
      run(s, w, ride({ throttle: true }), 6);
      expect(s.speed).toBeLessThan(0.1);
      // Turned away from the water, it rides off; turned into it, it stays put.
      const away = yaw >= 0 ? 1 : -1;
      for (const steer of yaw === 0 ? [1, -1] : [away]) {
        const t = { ...s };
        let wet = false;
        run(t, w, (r) => {
          const [fx, fz, rx, rz] = axles(r.x, r.z, r.yaw);
          if (!land(fx, fz) || !land(rx, rz)) wet = true;
          return ride({ throttle: true, steer });
        }, 3);
        expect(wet).toBe(false);
        expect(t.z).toBeLessThan(s.z - 1);
      }
      if (yaw !== 0) {
        const into = { ...s };
        run(into, w, ride({ throttle: true, steer: -away }), 2);
        expect(Math.max(axles(into.x, into.z, into.yaw)[1], axles(into.x, into.z, into.yaw)[3])).toBeLessThan(10);
      }
    }
  });

  it("backs away from the water at a walking pace, even on sand", () => {
    const w = world({ land: (_x, z) => z < 10, surface: "sand" });
    const s = createRide(0, 0, 0, w);
    run(s, w, ride({ throttle: true }), 6);
    const z0 = s.z;
    run(s, w, ride({ brake: true }), 2);
    expect(s.z).toBeLessThan(z0 - 2);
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
