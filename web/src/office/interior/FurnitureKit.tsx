// The furniture of one floor. Every furniture type is drawn instanced: the code-built kit pieces
// as one instanced mesh per surface (oak, metal, fabric, ...), and the types with a detailed
// model (modelKit.ts) as one instanced mesh per model part. Monitors are split into three groups
// so neighbouring desks show different screens. While a model loads, or if it fails, the type
// falls back to its kit piece.
//
// Geometries and materials are shared for the session; the only per-mount resources are the
// instance buffers, freed on unmount. `groups` come from `buildInstanceGroups(layout)`; `floor`
// is the floor surface height in the parent group's frame.

import { useLoader } from "@react-three/fiber";
import { Component, type ReactNode, Suspense, useLayoutEffect, useMemo, useRef } from "react";
import { BufferGeometry, Float32BufferAttribute, type InstancedMesh, type Material, Matrix4, type MeshStandardMaterial } from "three";
import { type InstanceGroup, kitFor } from "./furnitureKit";
import { AssetGLTFLoader, optimizedUrl } from "../characters/loaders";
import { DECOR_SPECS, measuredBounds, MODEL_SPECS, modelUrl, partsBounds, prepareModel } from "./modelKit";
import { visualBoundsOf } from "./visualBounds";
import { SCREEN_ASPECT, SCREEN_VARIANTS, screenMaterial } from "./screens";
import { DECAL_OFFSET } from "./FloorShade";
import { onInteriorEnvMap, type Surface, surfaceMaterial } from "./surfaces";
import type { Theme } from "./themes";
import type { FurnitureType } from "./types";

type Props = { groups: readonly InstanceGroup[]; theme: Theme; floor?: number };

export function Instances({ geometry, material, matrices }: { geometry: BufferGeometry; material: Material; matrices: readonly number[][] }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new Matrix4();
    matrices.forEach((elements, i) => mesh.setMatrixAt(i, m.fromArray(elements)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    return () => mesh.dispose(); // the instance buffer only; geometry and material are shared
  }, [matrices]);
  return <instancedMesh ref={ref} args={[geometry, material, matrices.length]} castShadow receiveShadow />;
}

/** Rugs lie a few millimetres over the floor and its zone patches. */
const RUGS: ReadonlySet<FurnitureType> = new Set(["rug", "rugAlt", "rugLarge"]);

const decals = new Map<string, MeshStandardMaterial>();

/**
 * A rug's material: its surface, pulled toward the camera in the depth test exactly as much as
 * the floor patches are (`patchMaterial` in floorTextures.ts). A patch's offset grows with how
 * steeply the floor recedes, so at a low or distant view it outgrew the rug's 12 mm and the patch
 * drew over the rug (parts of it vanished as the camera moved). With the same offset on both,
 * the two shift together and the rug's height above the patch decides, at every angle.
 * `FloorShade` uses the same offset for the contact shadows over both.
 */
function decalMaterial(theme: Theme, surface: Surface): MeshStandardMaterial {
  const key = `${theme}:${surface}`;
  let m = decals.get(key);
  if (!m) {
    const c = surfaceMaterial(theme, surface).clone();
    c.polygonOffset = true;
    c.polygonOffsetFactor = DECAL_OFFSET.factor;
    c.polygonOffsetUnits = DECAL_OFFSET.units;
    onInteriorEnvMap((t) => {
      c.envMap = t;
      c.needsUpdate = true;
    });
    decals.set(key, (m = c));
  }
  return m;
}

function KitType({ group, theme }: { group: InstanceGroup; theme: Theme }) {
  const parts = kitFor(theme).parts[group.type];
  const rug = RUGS.has(group.type);
  return (
    <>
      {parts.map((p) => (
        <Instances
          key={`${p.surface}:${group.matrices.length}`}
          geometry={p.geometry}
          material={rug ? decalMaterial(theme, p.surface) : surfaceMaterial(theme, p.surface)}
          matrices={group.matrices}
        />
      ))}
    </>
  );
}

/**
 * Planar UVs across a screen's face (its x and y extent), so the canvas fills it edge to edge.
 * With `keepAspect`, a screen narrower than the canvas (a 16:10 laptop against the 21:9 canvas)
 * shows the canvas's left part at its own proportions instead of squashing all of it.
 */
const screenUV = new WeakMap<BufferGeometry, BufferGeometry>();
export function withScreenUV(g: BufferGeometry, keepAspect = false): BufferGeometry {
  let out = screenUV.get(g);
  if (out) return out;
  out = g.clone();
  out.computeBoundingBox();
  const b = out.boundingBox!;
  const w = Math.max(b.max.x - b.min.x, 1e-6);
  const h = Math.max(b.max.y - b.min.y, 1e-6);
  // A screen leaning back is taller than its y extent.
  const span = keepAspect ? Math.min(w / Math.hypot(h, b.max.z - b.min.z) / SCREEN_ASPECT, 1) : 1;
  const pos = out.getAttribute("position");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = ((pos.getX(i) - b.min.x) / w) * span;
    uv[i * 2 + 1] = (pos.getY(i) - b.min.y) / h;
  }
  out.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  screenUV.set(g, out);
  return out;
}

function ModelType({ group, theme }: { group: InstanceGroup; theme: Theme }) {
  const spec = MODEL_SPECS[group.type]!;
  const gltf = useLoader(AssetGLTFLoader, optimizedUrl(modelUrl(spec.file)));
  const parts = useMemo(() => prepareModel(group.type, spec, theme, gltf.scene), [group.type, spec, theme, gltf.scene]);
  // Development: measure the model as drawn and compare it with the collision table.
  useMemo(() => {
    if (!import.meta.env.DEV || measuredBounds.has(group.type)) return;
    const m = partsBounds(parts);
    measuredBounds.set(group.type, m);
    const v = visualBoundsOf(group.type);
    const off = Math.max(Math.abs(m.minX - v.minX), Math.abs(m.maxX - v.maxX), Math.abs(m.minZ - v.minZ), Math.abs(m.maxZ - v.maxZ));
    if (off > 0.02) console.warn(`[interior] ${group.type}: visual bounds differ from visualBounds.ts by ${off.toFixed(2)} m`, m);
  }, [group.type, parts]);
  // Screens: one instanced mesh per variant, the placements dealt out in turn.
  const variants = useMemo(() => {
    const out: number[][][] = Array.from({ length: SCREEN_VARIANTS }, () => []);
    group.matrices.forEach((m, i) => out[i % SCREEN_VARIANTS].push(m));
    return out;
  }, [group.matrices]);
  return (
    <>
      {spec.keepKit && <KitType group={group} theme={theme} />}
      {parts.map((p, i) =>
        p.screen ? (
          variants.map((list, v) =>
            list.length ? <Instances key={`s${i}:${v}:${list.length}`} geometry={withScreenUV(p.geometry)} material={screenMaterial(v, theme)} matrices={list} /> : null,
          )
        ) : (
          <Instances key={`${i}:${group.matrices.length}`} geometry={p.geometry} material={p.material} matrices={group.matrices} />
        ),
      )}
    </>
  );
}

/** Falls back to the kit piece if a model fails to load. */
class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[interior] a furniture model failed to load; using the kit piece", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function FurnitureKit({ groups, theme, floor = 0 }: Props) {
  return (
    <group position={[0, floor, 0]}>
      {groups.map((g) => {
        const kit = <KitType key={`k:${g.type}:${theme}`} group={g} theme={theme} />;
        if (!MODEL_SPECS[g.type]) return kit;
        return (
          <ModelBoundary key={`m:${g.type}:${theme}`} fallback={kit}>
            <Suspense fallback={kit}>
              <ModelType group={g} theme={theme} />
            </Suspense>
          </ModelBoundary>
        );
      })}
    </group>
  );
}

/** Starts loading every model, so the first floor does not wait on them. */
export function preloadModels(): void {
  for (const spec of [...Object.values(MODEL_SPECS), ...Object.values(DECOR_SPECS)]) if (spec) useLoader.preload(AssetGLTFLoader, optimizedUrl(modelUrl(spec.file)));
}
