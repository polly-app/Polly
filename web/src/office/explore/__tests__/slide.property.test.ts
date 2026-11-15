// Feature: office-performance-and-feel, Property 18: Slide along walls and corners
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Cast, probedObstacles } from "../outdoorObstacles";
import { clearance, type Obstacle, slideStep } from "../slide";

const R = 0.3;
/** One frame at run speed, 60 fps. */
const STEP = 4.2 / 60;
const deg = (d: number) => (d * Math.PI) / 180;

/** Rotates (x, z) by angle a about the origin, then shifts by (ox, oz). */
const place = (x: number, z: number, a: number, ox: number, oz: number): [number, number] => [
  ox + Math.cos(a) * x + Math.sin(a) * z,
  oz - Math.sin(a) * x + Math.cos(a) * z,
];

/** A ray caster for one infinite vertical wall: the line through (px, pz) with unit normal (nx, nz). */
function planeCast(px: number, pz: number, nx: number, nz: number): Cast {
  return (ox, _oy, oz, dx, _dy, dz, maxDist) => {
    const denom = dx * nx + dz * nz;
    if (Math.abs(denom) < 1e-12) return maxDist;
    const t = ((px - ox) * nx + (pz - oz) * nz) / denom;
    return t >= 0 && t < maxDist ? t : maxDist;
  };
}

type WallKind = "segment" | "box" | "probed";

/**
 * A straight wall through the origin along local x (solid on +z), turned by `a` and shifted.
 * `obstaclesAt` gives the obstacles a frame sees from where the body stands (the outdoor set is
 * re-probed every frame, like the movement controller does).
 */
function straightWall(kind: WallKind, a: number, ox: number, oz: number): (x: number, z: number) => Obstacle[] {
  const [ax, az] = place(-50, 0, a, ox, oz);
  const [bx, bz] = place(50, 0, a, ox, oz);
  const [cx, cz] = place(0, 0.5, a, ox, oz);
  if (kind === "segment") return () => [{ kind: "segment", ax, az, bx, bz }];
  if (kind === "box") return () => [{ kind: "box", box: { cx, cz, hx: 50, hz: 0.5, yaw: a } }];
  // Solid side normal, pointing back toward the walkable side (-z local).
  const [nx, nz] = place(0, -1, a, 0, 0);
  const cast = planeCast(ax, az, nx, nz);
  return (x, z) => probedObstacles(x, 0, z, STEP + R + 0.25, cast);
}

const wallKind = fc.constantFrom<WallKind>("segment", "box", "probed");

describe("Property 18: slide along walls and corners", () => {
  it("slides along a straight wall at speed * sin(theta) for theta in 5..85 degrees from the normal", () => {
    fc.assert(
      fc.property(
        wallKind,
        fc.double({ min: 5, max: 85, noNaN: true }),
        fc.boolean(),
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.double({ min: -20, max: 20, noNaN: true }),
        fc.double({ min: -20, max: 20, noNaN: true }),
        (kind, theta, leftward, a, ox, oz) => {
          const obstaclesAt = straightWall(kind, a, ox, oz);
          // Touching the wall: the body centre is R in front of it.
          let [x, z] = place(0, -R, a, ox, oz);
          const t = deg(theta);
          const [mx, mz] = place((leftward ? -1 : 1) * Math.sin(t) * STEP, Math.cos(t) * STEP, a, 0, 0);
          const frames = 30;
          for (let i = 0; i < frames; i++) {
            const p = slideStep({ x, z }, { x: mx, z: mz }, R, obstaclesAt(x, z));
            x = p.x;
            z = p.z;
          }
          // Back to wall-local coordinates.
          const lx = Math.cos(a) * (x - ox) - Math.sin(a) * (z - oz);
          const lz = Math.sin(a) * (x - ox) + Math.cos(a) * (z - oz);
          const along = Math.abs(lx);
          const expected = frames * STEP * Math.sin(t);
          expect(Math.abs(along - expected)).toBeLessThanOrEqual(expected * 0.05);
          expect(Math.abs(lz + R)).toBeLessThan(0.01); // still against the wall, not in it
        },
      ),
      { numRuns: 200 },
    );
  });

  it("rounds a convex corner without ever stopping", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<"box" | "segments">("box", "segments"),
        fc.double({ min: 5, max: 85, noNaN: true }),
        fc.double({ min: 0.2, max: 3, noNaN: true }),
        fc.double({ min: 0.2, max: 3, noNaN: true }),
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        (kind, theta, hx, hz, a) => {
          // A box centred at the origin; the body slides along its -z face toward the +x corner.
          const obstacles: Obstacle[] =
            kind === "box"
              ? [{ kind: "box", box: { cx: 0, cz: 0, hx, hz, yaw: a } }]
              : ([
                  [-hx, -hz, hx, -hz],
                  [hx, -hz, hx, hz],
                  [hx, hz, -hx, hz],
                  [-hx, hz, -hx, -hz],
                ] as const).map(([x0, z0, x1, z1]) => {
                  const [ax, az] = place(x0, z0, a, 0, 0);
                  const [bx, bz] = place(x1, z1, a, 0, 0);
                  return { kind: "segment" as const, ax, az, bx, bz };
                });
          let [x, z] = place(hx - 0.1, -hz - R, a, 0, 0);
          const t = deg(theta);
          const [mx, mz] = place(Math.sin(t) * STEP, Math.cos(t) * STEP, a, 0, 0);
          let free = false;
          for (let i = 0; i < 4000 && !free; i++) {
            const p = slideStep({ x, z }, { x: mx, z: mz }, R, obstacles);
            const moved = Math.hypot(p.x - x, p.z - z);
            expect(moved).toBeGreaterThan(1e-4);
            x = p.x;
            z = p.z;
            expect(clearance(x, z, R, obstacles)).toBeGreaterThanOrEqual(-1e-3);
            // Past the corner: a full, unobstructed step.
            free = Math.abs(moved - STEP) < 1e-9;
          }
          expect(free).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("holds still (at most 5 mm per frame) when pushed into a concave corner", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<"segment" | "box">("segment", "box"),
        fc.double({ min: 20, max: 160, noNaN: true }),
        fc.double({ min: 0.05, max: 0.95, noNaN: true }),
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.double({ min: 1 / 240, max: 0.1, noNaN: true }),
        (kind, alpha, mix, a, dt) => {
          // Two walls from the origin, `alpha` degrees apart; the walkable wedge is between them.
          const half = deg(alpha) / 2;
          const dirs: [number, number][] = [
            [Math.sin(a + half), Math.cos(a + half)],
            [Math.sin(a - half), Math.cos(a - half)],
          ];
          const obstacles: Obstacle[] = dirs.map(([dx, dz], i) => {
            if (kind === "segment") return { kind: "segment", ax: 0, az: 0, bx: dx * 6, bz: dz * 6 };
            // A thin box along the wall, on the far side from the wedge.
            const side = i === 0 ? 1 : -1;
            const [nx, nz] = [dz * side, -dx * side];
            return { kind: "box", box: { cx: dx * 3 + nx * 0.05, cz: dz * 3 + nz * 0.05, hx: 0.05, hz: 3, yaw: Math.atan2(dx, dz) } };
          });
          // Start on the bisector a little out from where the body fits, and push toward the apex.
          // "Into the corner" means the push is opposed by both walls: its reverse lies between
          // the two wall normals, which are (180 - alpha) degrees apart around the bisector.
          const bx = Math.sin(a);
          const bz = Math.cos(a);
          const settled = R / Math.sin(half);
          let x = bx * (settled + 0.3);
          let z = bz * (settled + 0.3);
          const w = (mix - 0.5) * (Math.PI - deg(alpha)) * 0.9;
          const speed = 4.2 * dt;
          const mx = -Math.sin(a + w) * speed;
          const mz = -Math.cos(a + w) * speed;
          for (let i = 0; i < 3000; i++) {
            const p = slideStep({ x, z }, { x: mx, z: mz }, R, obstacles);
            x = p.x;
            z = p.z;
          }
          for (let i = 0; i < 30; i++) {
            const p = slideStep({ x, z }, { x: mx, z: mz }, R, obstacles);
            expect(Math.hypot(p.x - x, p.z - z)).toBeLessThanOrEqual(0.005);
            x = p.x;
            z = p.z;
          }
          expect(clearance(x, z, R, obstacles)).toBeGreaterThanOrEqual(-1e-3);
        },
      ),
      { numRuns: 200 },
    );
  });
});
