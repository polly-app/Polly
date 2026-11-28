// Snow lying on the floor: soft drifts and piles with uneven edges and a lumpy top, one mesh
// shape instanced at many sizes and turns. Fresh-snow white with a cold sheen; the sparkle is
// twinkling glows from the decor layout.

import { useLayoutEffect, useMemo, useRef } from "react";
import { BufferAttribute, BufferGeometry, type InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { onInteriorEnvMap } from "../surfaces";

export type Drift = { x: number; z: number; /** Radius along its length and across, and its height (metres). */ rx: number; rz: number; h: number; yaw: number };

/** A unit drift: radius 1, height 1, an irregular rim and a lumpy, slumped top. */
function driftGeometry(): BufferGeometry {
  const rings = 14;
  const segs = 48;
  const pos: number[] = [0, 1, 0];
  const lump = (a: number, k: number) => 0.5 * Math.sin(a * 3 + k) + 0.3 * Math.sin(a * 7 + k * 2.3) + 0.2 * Math.sin(a * 13 + k * 0.7);
  for (let r = 1; r <= rings; r++) {
    const t = r / rings;
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const edge = 1 + 0.16 * lump(a, 1.3);
      const rr = t * edge;
      // A soft cushion: flat-ish top, rounded fall-off, a feathered lip at the rim.
      // Lumps that ride up the slope: a few soft mounds, not a smooth dome.
      const mound = 0.22 * Math.sin(a * 2 + t * 4.1) * Math.sin(t * Math.PI) + 0.14 * Math.cos(a * 5 - t * 3) * Math.sin(t * Math.PI);
      const h = Math.pow(Math.max(0, 1 - t * t), 1.1) * (1 + mound + 0.1 * lump(a * 1.7, t * 5));
      pos.push(Math.cos(a) * rr, Math.max(0, h) * (t === 1 ? 0 : 1), Math.sin(a) * rr);
    }
  }
  const idx: number[] = [];
  for (let s = 0; s < segs; s++) idx.push(0, 1 + ((s + 1) % segs), 1 + s);
  for (let r = 1; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = 1 + (r - 1) * segs + s;
      const b = 1 + (r - 1) * segs + ((s + 1) % segs);
      const c = 1 + r * segs + s;
      const d = 1 + r * segs + ((s + 1) % segs);
      idx.push(a, b, d, a, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const GEOMETRY = driftGeometry();
let material: MeshStandardMaterial | null = null;
function snowMaterial(): MeshStandardMaterial {
  if (!material) {
    const m = new MeshStandardMaterial({ color: "#e8eef7", roughness: 0.92, metalness: 0, envMapIntensity: 1.1, emissive: "#c9d6ea", emissiveIntensity: 0.025 });
    onInteriorEnvMap((t) => {
      m.envMap = t;
      m.needsUpdate = true;
    });
    material = m;
  }
  return material;
}

export function SnowDrifts({ drifts }: { drifts: readonly Drift[] }) {
  const ref = useRef<InstancedMesh>(null);
  const matrices = useMemo(() => {
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    return drifts.map((d) => new Matrix4().compose(new Vector3(d.x, 0.004, d.z), q.setFromAxisAngle(up, d.yaw), new Vector3(d.rx, d.h, d.rz)));
  }, [drifts]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices]);
  if (drifts.length === 0) return null;
  return <instancedMesh key={drifts.length} ref={ref} args={[GEOMETRY, snowMaterial(), drifts.length]} receiveShadow />;
}
