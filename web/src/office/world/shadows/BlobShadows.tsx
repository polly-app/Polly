// Blob shadows for characters outside the Shadow_Cascade (Requirement 13).
//
// Characters register a position getter (their feet) under an id. Every frame each blob's target
// opacity is `1 - cascadeWeightAt(feet)`: 0 well inside the cascade (the real shadow shows), 1
// outside it, smooth across the cascade's 2.5 m border band. The drawn weight follows the target
// at a fixed rate, so a character crossing the border crossfades over 0.4 s (13.2). The blob lies
// on the ground under the character: the walkable surface outdoors, the character's own floor
// indoors, plus 0.01 m (13.3). Neutral black at 0.35 alpha, no brand colour, reads in both
// Themes (13.4). One InstancedMesh, one draw call.
//
// `blobWeight(id)` gives the current weight so a character can fade its real shadow the other way.

import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import {
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  DynamicDrawUsage,
} from "three";
import { surfaceHeight } from "../../explore/walkable";
import { interiorSession } from "../../interior/interiorStore";
import { stepBlobWeight } from "./blobWeight";
import { cascadeWeightAt } from "./cascadeState";

export type BlobPosition = { x: number; y: number; z: number };
export type BlobOptions = {
  /** Radius of the blob in metres. Default 0.5. */
  radius?: number;
  /** Where the ground is: "surface" (outdoor walkable surface, default) or "feet" (the given y). */
  ground?: "surface" | "feet";
  /** False while the character isn't drawn (a cached floor kept hidden): no blob then. */
  visible?: () => boolean;
};

type Blob = { get: () => BlobPosition; radius: number; ground: "surface" | "feet"; weight: number; visible?: () => boolean };

const blobs = new Map<string, Blob>();
const mat = new Matrix4();
const CAPACITY = 256;
/** Peak opacity of a blob. */
export const BLOB_ALPHA = 0.35;

/** Registers (or replaces) the blob of a character. `getPosition` returns its feet, world space. */
export function registerBlob(id: string, getPosition: () => BlobPosition, opts: BlobOptions = {}): void {
  const prev = blobs.get(id);
  blobs.set(id, { get: getPosition, radius: opts.radius ?? 0.5, ground: opts.ground ?? "surface", weight: prev?.weight ?? 1, visible: opts.visible });
}

export function unregisterBlob(id: string): void {
  blobs.delete(id);
}

/** The blob's current weight (0: real shadow only, 1: blob only), or 0 for an unknown id. */
export function blobWeight(id: string): number {
  return blobs.get(id)?.weight ?? 0;
}


const vertex = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute float aAlpha;
varying float vAlpha;
varying vec2 vUv;
void main() {
  vAlpha = aAlpha;
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const fragment = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uAlpha;
varying float vAlpha;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float a = uAlpha * vAlpha * (1.0 - smoothstep(0.35, 1.0, r));
  if (a <= 0.003) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
  #include <fog_fragment>
}`;

export function BlobShadows() {
  const mesh = useMemo(() => {
    const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const alpha = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1).setUsage(DynamicDrawUsage);
    geometry.setAttribute("aAlpha", alpha);
    const material = new ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uAlpha: { value: BLOB_ALPHA } }]),
      transparent: true,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    });
    const m = new InstancedMesh(geometry, material, CAPACITY);
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.count = 0;
    m.name = "BlobShadows";
    return m;
  }, []);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.1);
    const alpha = mesh.geometry.getAttribute("aAlpha") as InstancedBufferAttribute;
    const a = alpha.array as Float32Array;
    let n = 0;
    for (const blob of blobs.values()) {
      if (blob.visible && !blob.visible()) continue;
      const p = blob.get();
      const target = 1 - cascadeWeightAt(p);
      blob.weight = stepBlobWeight(blob.weight, target, step);
      if (blob.weight <= 0 || n >= CAPACITY) continue;
      const y = blob.ground === "feet" || interiorSession.active ? p.y : surfaceHeight(p.x, p.z);
      const s = blob.radius * 2;
      mat.makeScale(s, 1, s).setPosition(p.x, y + 0.01, p.z);
      mesh.setMatrixAt(n, mat);
      a[n] = blob.weight;
      n++;
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (n > 0) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, n * 16);
      mesh.instanceMatrix.needsUpdate = true;
      alpha.clearUpdateRanges();
      alpha.addUpdateRange(0, n);
      alpha.needsUpdate = true;
    }
  });

  return <primitive object={mesh} />;
}
