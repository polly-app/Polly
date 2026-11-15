// Feature: hq-interior-lobby-lift-floors, Property 21: Detail culling keeps exactly the near instances and restores everything
import fc from "fast-check";
import { BoxGeometry, Color, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import { createDetailCull } from "../detailCull";
import { selectVisible } from "../detailCullCore";

const instanceSet = fc.array(
  fc.record({
    x: fc.double({ min: -300, max: 300, noNaN: true }),
    z: fc.double({ min: -300, max: 300, noNaN: true }),
    tint: fc.double({ min: 0, max: 1, noNaN: true }),
  }),
  { minLength: 0, maxLength: 60 },
);
const player = fc.record({ x: fc.double({ min: -50, max: 50, noNaN: true }), z: fc.double({ min: -50, max: 50, noNaN: true }) });
const dist = fc.double({ min: 0, max: 200, noNaN: true });
const radius = fc.double({ min: 0, max: 20, noNaN: true });

function makeMesh(items: { x: number; z: number; tint: number }[]) {
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), items.length);
  const m = new Matrix4();
  const c = new Color();
  items.forEach((it, i) => {
    mesh.setMatrixAt(i, m.makeTranslation(it.x, 0, it.z));
    mesh.setColorAt(i, c.setScalar(it.tint));
  });
  const xz = new Float32Array(items.length * 2);
  items.forEach((it, i) => xz.set([it.x, it.z], i * 2));
  return { mesh, xz };
}

describe("Property 21: selectVisible", () => {
  it("returns exactly the indices within reach, in order", () => {
    fc.assert(
      fc.property(instanceSet, player, dist, radius, (items, p, d, r) => {
        const { xz } = makeMesh(items);
        const got = Array.from(selectVisible(xz, items.length, p.x, p.z, d, r));
        const want = items.flatMap((_, i) => (Math.max(0, Math.hypot(xz[i * 2] - p.x, xz[i * 2 + 1] - p.z) - r) <= d ? [i] : []));
        expect(got).toEqual(want);
      }),
      { numRuns: 100 },
    );
  });
});

describe("Property 21: the detail cull registry", () => {
  it("keeps near instances intact, restores every buffer and count, and is idempotent", () => {
    fc.assert(
      fc.property(instanceSet, player, dist, radius, (items, p, d, r) => {
        const cull = createDetailCull(d);
        const { mesh, xz } = makeMesh(items);
        const matrices = mesh.instanceMatrix.array.slice();
        const colors = mesh.instanceColor?.array.slice();
        cull.registerInstances(mesh, xz, r);

        cull.apply(p.x, p.z);
        const kept = Array.from(selectVisible(xz, items.length, p.x, p.z, d, r));
        expect(mesh.count).toBe(kept.length);
        kept.forEach((idx, k) => {
          expect(Array.from(mesh.instanceMatrix.array.slice(k * 16, k * 16 + 16))).toEqual(Array.from(matrices.slice(idx * 16, idx * 16 + 16)));
          if (colors) expect(Array.from(mesh.instanceColor!.array.slice(k * 3, k * 3 + 3))).toEqual(Array.from(colors.slice(idx * 3, idx * 3 + 3)));
        });

        // Applying twice equals applying once.
        const once = mesh.instanceMatrix.array.slice();
        cull.apply(p.x, p.z);
        expect(Array.from(mesh.instanceMatrix.array)).toEqual(Array.from(once));
        expect(mesh.count).toBe(kept.length);

        cull.restore();
        expect(mesh.count).toBe(items.length);
        expect(Array.from(mesh.instanceMatrix.array)).toEqual(Array.from(matrices));
        if (colors) expect(Array.from(mesh.instanceColor!.array)).toEqual(Array.from(colors));
      }),
      { numRuns: 100 },
    );
  });

  it("hides and shows whole objects by the same rule", () => {
    fc.assert(
      fc.property(fc.array(fc.record({ x: fc.double({ min: -300, max: 300, noNaN: true }), z: fc.double({ min: -300, max: 300, noNaN: true }) }), { maxLength: 30 }), player, dist, radius, (objs, p, d, r) => {
        const cull = createDetailCull(d);
        const meshes = objs.map((o) => {
          const mesh = new Mesh();
          cull.registerObject(mesh, o.x, o.z, r);
          return mesh;
        });
        cull.apply(p.x, p.z);
        objs.forEach((o, i) => expect(meshes[i].visible).toBe(Math.max(0, Math.hypot(o.x - p.x, o.z - p.z) - r) <= d));
        cull.restore();
        for (const m of meshes) expect(m.visible).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("recomputes on update only after the player has moved more than 5 m", () => {
    const cull = createDetailCull(50);
    const items = Array.from({ length: 40 }, (_, i) => ({ x: i * 4 - 80, z: 0, tint: 0.5 }));
    const { mesh, xz } = makeMesh(items);
    cull.registerInstances(mesh, xz, 0);
    cull.apply(0, 0);
    const first = mesh.count;
    cull.update(4, 0); // within 5 m: unchanged
    expect(mesh.count).toBe(first);
    cull.update(30, 0); // moved: recomputed for the new position
    expect(mesh.count).toBe(selectVisible(xz, items.length, 30, 0, 50, 0).length);
    cull.restore();
    cull.update(60, 0); // not applied: nothing happens
    expect(mesh.count).toBe(items.length);
  });

  it("applies to something registered while already culling, and unregistering restores it", () => {
    const cull = createDetailCull(10);
    cull.apply(0, 0);
    const far = new Mesh();
    const off = cull.registerObject(far, 100, 0, 1);
    expect(far.visible).toBe(false);
    off();
    expect(far.visible).toBe(true);
  });
});
