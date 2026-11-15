// Feature: office-performance-and-feel, Property 16: No penetration and no hidden margin
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BODY_RADIUS } from "../constants";
import { interiorObstacles, interiorSlideWorld, onInteriorFloor } from "../interiorObstacles";
import { createPlayer, stepPlayer, type World } from "../movement";
import { type Box2, clearance, contactWith, type Obstacle } from "../slide";
import { localToWorld, localYawToWorld, worldToLocal } from "../../interior/hqFrame";
import { interiorSession } from "../../interior/interiorStore";
import { layoutFor } from "../../interior/layouts";

const R = BODY_RADIUS;
/** Allowed overlap: Body_Radius minus 0.01 m (Requirement 20.5). */
const TOL = 0.01;

/** Small deterministic PRNG, so a run's 10,000 steps come from one generated seed. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Step = { forward: number; right: number; run: boolean; yaw: number; dt: number };

function steps(seed: number, count: number): Step[] {
  const r = prng(seed);
  const out: Step[] = [];
  let hold = 0;
  let cur: Step = { forward: 1, right: 0, run: false, yaw: 0, dt: 1 / 60 };
  for (let i = 0; i < count; i++) {
    // Keys are held for a while, like a person walking, then change.
    if (hold-- <= 0) {
      hold = Math.floor(r() * 90);
      cur = { forward: Math.floor(r() * 3) - 1, right: Math.floor(r() * 3) - 1, run: r() < 0.5, yaw: (r() * 2 - 1) * Math.PI, dt: 0 };
    }
    out.push({ ...cur, dt: 1 / 240 + r() * (0.1 - 1 / 240) });
  }
  return out;
}

/** A flat open floor with these obstacles. */
const flatWorld = (obstacles: Obstacle[]): World => ({
  isWalkable: () => true,
  groundHeight: () => 0,
  obstacles: () => obstacles,
  radius: R,
});

const box = fc.record({
  cx: fc.double({ min: -6, max: 6, noNaN: true }),
  cz: fc.double({ min: -6, max: 6, noNaN: true }),
  hx: fc.double({ min: 0.05, max: 1.5, noNaN: true }),
  hz: fc.double({ min: 0.05, max: 1.5, noNaN: true }),
  yaw: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
});

describe("Property 16: no penetration and no hidden margin", () => {
  it("keeps the body centre at least Body_Radius - 0.01 m from random furniture over up to 10,000 steps", () => {
    fc.assert(
      fc.property(fc.array(box, { minLength: 1, maxLength: 12 }), fc.integer(), fc.integer({ min: 1, max: 10000 }), (boxes, seed, count) => {
        const obstacles: Obstacle[] = boxes.map((b) => ({ kind: "box", box: b }));
        // A ring of walls round the 16 m square, so the walk stays among the furniture.
        for (const [ax, az, bx, bz] of [[-8, -8, 8, -8], [8, -8, 8, 8], [8, 8, -8, 8], [-8, 8, -8, -8]]) obstacles.push({ kind: "segment", ax, az, bx, bz });
        // Start at the first clear grid point.
        let start: [number, number] | null = null;
        for (let i = -7; i <= 7 && !start; i += 0.5) for (let j = -7; j <= 7 && !start; j += 0.5) if (clearance(i, j, R, obstacles) > 0) start = [i, j];
        if (!start) return;
        const world = flatWorld(obstacles);
        const p = createPlayer(start[0], start[1], 0, world);
        for (const st of steps(seed, count)) {
          stepPlayer(p, { forward: st.forward, right: st.right, run: st.run, jump: false }, st.dt, st.yaw, world);
          const c = clearance(p.x, p.z, R, obstacles);
          if (c < -TOL) expect.fail(`body centre ${R + c} m from an obstacle at (${p.x}, ${p.z})`);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("keeps the body clear of the real layout's walls, core and furniture on every floor", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 27 }), fc.integer({ min: 0, max: 9999 }), fc.integer(), fc.integer({ min: 1, max: 10000 }), (level, seed, rng, count) => {
        interiorSession.active = true;
        interiorSession.level = level;
        interiorSession.seed = seed;
        const layout = layoutFor(level, seed);
        const obstacles = interiorObstacles(layout);
        const lobby = layout.liftLobby;
        const [wx, wz] = localToWorld((lobby.x0 + lobby.x1) / 2, (lobby.z0 + lobby.z1) / 2);
        const p = createPlayer(wx, wz, localYawToWorld(0), interiorSlideWorld);
        for (const st of steps(rng, count)) {
          stepPlayer(p, { forward: st.forward, right: st.right, run: st.run, jump: false }, st.dt, st.yaw, interiorSlideWorld);
          const c = clearance(p.x, p.z, R, obstacles);
          if (c < -TOL) expect.fail(`level ${level} seed ${seed}: body centre ${R + c} m from an obstacle`);
          const [lx, lz] = worldToLocal(p.x, p.z);
          if (!onInteriorFloor(layout, lx, lz)) expect.fail(`level ${level} seed ${seed}: left the floor at (${lx}, ${lz})`);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("walks up to within 0.1 m of a piece of furniture from any direction", () => {
    fc.assert(
      fc.property(box, fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }), fc.boolean(), (b: Box2, dir, run) => {
        const obstacles: Obstacle[] = [{ kind: "box", box: b }];
        const world = flatWorld(obstacles);
        // Start 3 m out from the box in direction `dir`, then walk at its nearest point.
        const sx = b.cx + Math.sin(dir) * (Math.hypot(b.hx, b.hz) + 3);
        const sz = b.cz + Math.cos(dir) * (Math.hypot(b.hx, b.hz) + 3);
        const c = contactWith(obstacles[0], sx, sz);
        const yaw = Math.atan2(-c.nx, -c.nz);
        const p = createPlayer(sx, sz, yaw, world);
        let closest = Infinity;
        for (let i = 0; i < 240; i++) {
          stepPlayer(p, { forward: 1, right: 0, run, jump: false }, 1 / 60, yaw, world);
          const gap = contactWith(obstacles[0], p.x, p.z).d - R;
          expect(gap).toBeGreaterThanOrEqual(-TOL);
          closest = Math.min(closest, gap);
        }
        // The body's surface reaches the furniture's visual bounds: no hidden margin.
        expect(closest).toBeLessThanOrEqual(0.1);
      }),
      { numRuns: 200 },
    );
  });
});
