// Strands of lights: the wires merged into one thin mesh, every bulb one instance of a small
// self-lit bulb, and every bulb's halo a glow in the season's GlowField. Three draw calls for any
// number of strands.

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { BufferGeometry, CatmullRomCurve3, Color, type InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, TubeGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Glow } from "./GlowField";
import { bulbsOf, type Strand, wireOf } from "./strands";

/** A small bulb, a little taller than wide (a fairy light's rice bulb). */
const BULB = new SphereGeometry(1, 8, 6).scale(0.011, 0.016, 0.011);
const BULB_MATERIAL = new MeshBasicMaterial({ toneMapped: false });
const WIRE_MATERIAL = new MeshStandardMaterial({ color: "#1d2219", roughness: 0.55, metalness: 0 });

/** The halos of a set of strands, for the season's GlowField. */
export function strandGlows(strands: readonly Strand[]): Glow[] {
  const out: Glow[] = [];
  for (const s of strands) {
    bulbsOf(s).forEach(([x, y, z], i) => {
      out.push({ x, y, z, w: s.halo ?? 0.1, color: s.colors[i % s.colors.length], strength: s.strength ?? 1.4, mode: s.twinkle ? "twinkle" : "steady" });
    });
  }
  return out;
}

function wireGeometry(strands: readonly Strand[]): BufferGeometry | null {
  const parts = strands.map((s) => {
    const curve = new CatmullRomCurve3(wireOf(s).map(([x, y, z]) => new Vector3(x, y, z)));
    return new TubeGeometry(curve, 24, 0.0028, 3, false);
  });
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Self-lit bulbs at the given points, one instanced draw. */
export function Bulbs({ points, colors }: { points: readonly [number, number, number][]; colors: readonly string[] }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new Matrix4();
    const c = new Color();
    points.forEach((p, i) => {
      mesh.setMatrixAt(i, m.makeTranslation(p[0], p[1], p[2]));
      // Lit glass: brighter than its colour, so it reads as a light, not a bead.
      mesh.setColorAt(i, c.set(colors[i % colors.length]).multiplyScalar(1.6));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [points, colors]);
  if (points.length === 0) return null;
  return <instancedMesh key={points.length} ref={ref} args={[BULB, BULB_MATERIAL, points.length]} />;
}

export function StringLights({ strands, bulbColor }: { strands: readonly Strand[]; /** Overrides each bulb's own colour (a warm white glass). */ bulbColor?: string }) {
  const wires = useMemo(() => wireGeometry(strands), [strands]);
  const { points, colors } = useMemo(() => {
    const points: [number, number, number][] = [];
    const colors: string[] = [];
    for (const s of strands) bulbsOf(s).forEach((p, i) => (points.push(p), colors.push(bulbColor ?? s.colors[i % s.colors.length])));
    return { points, colors };
  }, [strands, bulbColor]);
  useEffect(() => () => wires?.dispose(), [wires]);
  return (
    <>
      {wires && <mesh geometry={wires} material={WIRE_MATERIAL} />}
      <Bulbs points={points} colors={colors} />
    </>
  );
}
