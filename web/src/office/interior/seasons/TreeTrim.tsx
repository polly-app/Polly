// Dressing for a Christmas tree: glass baubles on the surface of its cone, each with a small gold
// cap, in a few colours and two sizes; one instanced draw for the baubles and one for the caps.
// The fairy lights round the tree come from `treeLights` (bulbs and halos).

import { useLayoutEffect, useRef } from "react";
import { Color, CylinderGeometry, type InstancedMesh, Matrix4, MeshStandardMaterial, SphereGeometry } from "three";
import { mulberry32 } from "../../world/noise";
import { onInteriorEnvMap } from "../surfaces";
import type { V3 } from "./strands";

/** A tree's dressable cone: its foot, where the branches start and end, and the widest radius. */
export type TreeCone = { x: number; z: number; y0: number; y1: number; r0: number };

export type Bauble = { p: V3; r: number; color: string };

/**
 * Baubles spread evenly over the cone's surface (denser where the cone is wider), sitting a little
 * inside the needle tips. Seeded: the same tree always gets the same dressing.
 */
export function baublesOn(cone: TreeCone, count: number, colors: readonly string[], seed = 7): Bauble[] {
  const rand = mulberry32(seed);
  const out: Bauble[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    // Uniform over a cone's area: more near the base.
    const t = 1 - Math.sqrt((i + 0.5) / count);
    const y = cone.y0 + (cone.y1 - cone.y0) * t;
    const r = cone.r0 * (1 - t) * 0.9;
    const a = i * golden + rand() * 0.4;
    const big = rand() < 0.3;
    out.push({ p: [cone.x + Math.cos(a) * r, y - 0.03, cone.z + Math.sin(a) * r], r: big ? 0.055 : 0.038, color: colors[i % colors.length] });
  }
  return out;
}

const SPHERE = new SphereGeometry(1, 16, 12);
const CAP = new CylinderGeometry(0.22, 0.22, 0.3, 8);

let materials: { glass: MeshStandardMaterial; cap: MeshStandardMaterial } | null = null;
function baubleMaterials() {
  if (!materials) {
    // Mirrored glass: a mostly metallic, glossy finish, coloured per bauble.
    const glass = new MeshStandardMaterial({ color: "#ffffff", metalness: 0.75, roughness: 0.16, envMapIntensity: 1.6 });
    const cap = new MeshStandardMaterial({ color: "#c9a14a", metalness: 1, roughness: 0.3 });
    onInteriorEnvMap((t) => {
      glass.envMap = t;
      cap.envMap = t;
      glass.needsUpdate = true;
      cap.needsUpdate = true;
    });
    materials = { glass, cap };
  }
  return materials;
}

export function Baubles({ baubles }: { baubles: readonly Bauble[] }) {
  const glassRef = useRef<InstancedMesh>(null);
  const capRef = useRef<InstancedMesh>(null);
  const m = baubleMaterials();
  useLayoutEffect(() => {
    const g = glassRef.current;
    const c = capRef.current;
    if (!g || !c) return;
    const mat = new Matrix4();
    const col = new Color();
    baubles.forEach((b, i) => {
      g.setMatrixAt(i, mat.makeScale(b.r, b.r, b.r).setPosition(b.p[0], b.p[1], b.p[2]));
      g.setColorAt(i, col.set(b.color));
      c.setMatrixAt(i, mat.makeScale(b.r, b.r, b.r).setPosition(b.p[0], b.p[1] + b.r * 1.05, b.p[2]));
    });
    g.instanceMatrix.needsUpdate = true;
    c.instanceMatrix.needsUpdate = true;
    if (g.instanceColor) g.instanceColor.needsUpdate = true;
    g.computeBoundingSphere();
    c.computeBoundingSphere();
  }, [baubles]);
  const n = baubles.length;
  if (n === 0) return null;
  return (
    <>
      <instancedMesh key={`b${n}`} ref={glassRef} args={[SPHERE, m.glass, n]} castShadow />
      <instancedMesh key={`c${n}`} ref={capRef} args={[CAP, m.cap, n]} />
    </>
  );
}
