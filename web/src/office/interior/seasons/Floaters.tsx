// Candles floating in the air (Halloween) and the threads hanging stars and baubles from the
// ceiling (Christmas): one instanced draw each. Flames and glints are glows in the GlowField.

import { useLayoutEffect, useRef } from "react";
import { CylinderGeometry, type InstancedMesh, Matrix4, MeshStandardMaterial } from "three";

export type Candle = { x: number; y: number; z: number; h: number };
export type Thread = { x: number; z: number; y0: number; y1: number; /** A blackened iron chain (lanterns, chandeliers) rather than a fine thread. */ chain?: boolean };

const WAX = new CylinderGeometry(0.024, 0.026, 1, 10, 1).translate(0, 0.5, 0);
const WAX_MATERIAL = new MeshStandardMaterial({ color: "#efe6d2", roughness: 0.55, emissive: "#ffb46a", emissiveIntensity: 0.18 });
const THREAD = new CylinderGeometry(0.0012, 0.0012, 1, 3, 1).translate(0, 0.5, 0);
const THREAD_MATERIAL = new MeshStandardMaterial({ color: "#d8c79c", roughness: 0.6, metalness: 0.4 });
const CHAIN = new CylinderGeometry(0.007, 0.007, 1, 6, 1).translate(0, 0.5, 0);
const CHAIN_MATERIAL = new MeshStandardMaterial({ color: "#1d1a18", roughness: 0.45, metalness: 0.8 });

function useMatrices(ref: React.RefObject<InstancedMesh | null>, matrices: Matrix4[]) {
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [ref, matrices]);
}

export function FloatingCandles({ candles }: { candles: readonly Candle[] }) {
  const ref = useRef<InstancedMesh>(null);
  const matrices = candles.map((c) => new Matrix4().makeScale(1, c.h, 1).setPosition(c.x, c.y, c.z));
  useMatrices(ref, matrices);
  if (candles.length === 0) return null;
  return <instancedMesh key={candles.length} ref={ref} args={[WAX, WAX_MATERIAL, candles.length]} />;
}

function Lines({ threads, chain }: { threads: readonly Thread[]; chain: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  const matrices = threads.map((t) => new Matrix4().makeScale(1, t.y1 - t.y0, 1).setPosition(t.x, t.y0, t.z));
  useMatrices(ref, matrices);
  if (threads.length === 0) return null;
  return <instancedMesh key={threads.length} ref={ref} args={chain ? [CHAIN, CHAIN_MATERIAL, threads.length] : [THREAD, THREAD_MATERIAL, threads.length]} />;
}

export function Threads({ threads }: { threads: readonly Thread[] }) {
  return (
    <>
      <Lines threads={threads.filter((t) => !t.chain)} chain={false} />
      <Lines threads={threads.filter((t) => t.chain)} chain />
    </>
  );
}
