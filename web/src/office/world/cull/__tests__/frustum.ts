// Test helper: random perspective frusta as packed planes, built with three.js's own Frustum.
import fc from "fast-check";
import { Frustum, Matrix4, PerspectiveCamera } from "three";
import { packPlanes, type Plane } from "../lodSelect";

export type CameraPose = { x: number; y: number; z: number; yaw: number; pitch: number; fov: number; aspect: number };

export const cameraPose: fc.Arbitrary<CameraPose> = fc.record({
  x: fc.double({ min: -350, max: 350, noNaN: true }),
  y: fc.double({ min: 1, max: 200, noNaN: true }),
  z: fc.double({ min: -350, max: 350, noNaN: true }),
  yaw: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  pitch: fc.double({ min: -1.2, max: 1.2, noNaN: true }),
  fov: fc.double({ min: 30, max: 90, noNaN: true }),
  aspect: fc.double({ min: 1, max: 2.5, noNaN: true }),
});

export const sphere = fc.record({
  x: fc.double({ min: -350, max: 350, noNaN: true }),
  y: fc.double({ min: -20, max: 120, noNaN: true }),
  z: fc.double({ min: -350, max: 350, noNaN: true }),
  r: fc.double({ min: 0.1, max: 20, noNaN: true }),
});

export function frustumOf(p: CameraPose): { planes: Plane[]; packed: Float32Array } {
  const cam = new PerspectiveCamera(p.fov, p.aspect, 0.3, 2000);
  cam.position.set(p.x, p.y, p.z);
  cam.rotation.set(p.pitch, p.yaw, 0, "YXZ");
  cam.updateMatrixWorld(true);
  const f = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const planes = f.planes.map((pl) => ({ nx: pl.normal.x, ny: pl.normal.y, nz: pl.normal.z, d: pl.constant }));
  return { planes, packed: packPlanes(planes) };
}

export function pointInside(planes: readonly Plane[], x: number, y: number, z: number): boolean {
  return planes.every((p) => p.nx * x + p.ny * y + p.nz * z + p.d >= 0);
}

export function unitSet(spheres: readonly { x: number; y: number; z: number; r: number }[]) {
  const centers = new Float32Array(spheres.length * 3);
  const radii = new Float32Array(spheres.length);
  spheres.forEach((s, i) => {
    centers.set([s.x, s.y, s.z], i * 3);
    radii[i] = s.r;
  });
  return { centers, radii, count: spheres.length };
}

/** Points inside the sphere: centre, the six axis extremes (pulled in a hair) and some fixed directions. */
export function samplePoints(s: { x: number; y: number; z: number; r: number }): [number, number, number][] {
  const out: [number, number, number][] = [[s.x, s.y, s.z]];
  const k = s.r * 0.999;
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.577, 0.577, 0.577], [-0.577, 0.577, -0.577], [0.577, -0.577, -0.577], [-0.577, -0.577, 0.577]];
  for (const [a, b, c] of dirs) out.push([s.x + a * k, s.y + b * k, s.z + c * k]);
  return out;
}
