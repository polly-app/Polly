// Black paper bats, the classic Halloween cut-out: one silhouette, its wings folded a little off
// the surface, stuck in a rising flock on a wall or the glass. One instanced draw.

import { useLayoutEffect, useMemo, useRef } from "react";
import { DoubleSide, Euler, type InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Shape, ShapeGeometry, Vector3 } from "three";

/** A bat 1 m across the wings, facing +z, its body on the y axis. */
function batGeometry(): ShapeGeometry {
  const s = new Shape();
  // Right half from the bottom of the body round to the top of the head, then the left half back.
  const right: [string, number[]][] = [
    ["m", [0, -0.14]],
    ["q", [0.05, -0.11, 0.06, -0.06]],
    ["q", [0.12, -0.03, 0.17, -0.09]],
    ["q", [0.21, -0.02, 0.29, -0.07]],
    ["q", [0.33, 0.0, 0.41, -0.04]],
    ["q", [0.44, 0.03, 0.5, 0.09]],
    ["q", [0.38, 0.17, 0.25, 0.12]],
    ["q", [0.14, 0.12, 0.07, 0.07]],
    ["l", [0.055, 0.17]],
    ["l", [0.03, 0.1]],
    ["q", [0.0, 0.12, -0.03, 0.1]],
  ];
  for (const [op, a] of right) {
    if (op === "m") s.moveTo(a[0], a[1]);
    else if (op === "l") s.lineTo(a[0], a[1]);
    else s.quadraticCurveTo(a[0], a[1], a[2], a[3]);
  }
  // Mirror: walk the right half backwards with x negated.
  const left: [string, number[]][] = [
    ["l", [-0.055, 0.17]],
    ["l", [-0.07, 0.07]],
    ["q", [-0.14, 0.12, -0.25, 0.12]],
    ["q", [-0.38, 0.17, -0.5, 0.09]],
    ["q", [-0.44, 0.03, -0.41, -0.04]],
    ["q", [-0.33, 0.0, -0.29, -0.07]],
    ["q", [-0.21, -0.02, -0.17, -0.09]],
    ["q", [-0.12, -0.03, -0.06, -0.06]],
    ["q", [-0.05, -0.11, 0, -0.14]],
  ];
  for (const [op, a] of left) {
    if (op === "l") s.lineTo(a[0], a[1]);
    else s.quadraticCurveTo(a[0], a[1], a[2], a[3]);
  }
  const g = new ShapeGeometry(s, 6);
  // Fold the wings toward the viewer along the body, as a pressed paper bat does.
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i));
    if (x > 0.06) pos.setZ(i, (x - 0.06) * 0.32);
  }
  g.computeVertexNormals();
  return g;
}

const GEOMETRY = batGeometry();
const MATERIAL = new MeshStandardMaterial({ color: "#151216", roughness: 0.9, metalness: 0, side: DoubleSide });

export type Bat = { x: number; y: number; z: number; /** Facing (radians about +y): the way its front looks. */ yaw: number; roll: number; span: number };

export function PaperBats({ bats }: { bats: readonly Bat[] }) {
  const ref = useRef<InstancedMesh>(null);
  const matrices = useMemo(() => {
    const q = new Quaternion();
    const e = new Euler();
    return bats.map((b) => new Matrix4().compose(new Vector3(b.x, b.y, b.z), q.setFromEuler(e.set(0, b.yaw, b.roll, "YXZ")), new Vector3(b.span, b.span, b.span)));
  }, [bats]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices]);
  if (bats.length === 0) return null;
  return <instancedMesh key={bats.length} ref={ref} args={[GEOMETRY, MATERIAL, bats.length]} />;
}
