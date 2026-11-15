// Feature: office-performance-and-feel, Property 4: Culling never removes a visible unit
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { selectAll, sphereInFrustum } from "../lodSelect";
import { cameraPose, frustumOf, pointInside, samplePoints, sphere, unitSet } from "./frustum";

const BANDS = { near: 25, far: 80, band: 2, hysteresis: 1 };

describe("Property 4: culling never removes a visible unit", () => {
  it("keeps every unit with a point in the frustum and drops every unit wholly outside a plane", () => {
    fc.assert(
      fc.property(cameraPose, fc.array(sphere, { maxLength: 80 }), (pose, spheres) => {
        const { planes, packed } = frustumOf(pose);
        const units = unitSet(spheres);
        const n = spheres.length;
        const out = { lod: new Uint8Array(n), next: new Uint8Array(n), visible: new Uint8Array(n), fade: new Float32Array(n) };
        selectAll({ x: pose.x, y: pose.y, z: pose.z, planes: packed }, units, new Uint8Array(n), BANDS, out);
        spheres.forEach((s0, i) => {
          // The stored (float32) sphere is what the system tests.
          const s = { x: units.centers[i * 3], y: units.centers[i * 3 + 1], z: units.centers[i * 3 + 2], r: units.radii[i] };
          if (samplePoints(s).some(([x, y, z]) => pointInside(planes, x, y, z))) expect(out.visible[i]).toBe(1);
          const outside = planes.some((p) => p.nx * s.x + p.ny * s.y + p.nz * s.z + p.d < -s.r * 1.0001 - 1e-6);
          if (outside) expect(out.visible[i]).toBe(0);
          expect(out.visible[i] === 1).toBe(sphereInFrustum(s, planes));
          void s0;
        });
      }),
      { numRuns: 200 },
    );
  });
});
