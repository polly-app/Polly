// Material tweaks for Rocketbox avatars (shown as authored, no recolouring):
// - body and head: roughness comes from the avatar's roughness map (made from Rocketbox's specular
//   map), so eyes, lips and skin catch the light and cloth stays matte; inside the HQ they also
//   reflect the room environment a little
// - hair and eyelash cards ("_opacity"): alpha-tested, so no transparency sorting problems
//   (alpha-to-coverage would soften the edges, but where MSAA is off it shows the cards' faint
//   fringes as grey streaks), and no environment map (the cards are flat, so the reflection shows
//   up as grey streaks across the hair)
// - glasses ("_glasses"): frames and lenses share one alpha texture; alpha-test keeps lenses clear
// Every texture gets anisotropic filtering, so cloth and faces stay sharp at an angle.
//
// Far characters (beyond the Near_Zone) draw with a variant of each body and head material that
// samples its textures 1.5 mip levels lower (Requirement 9.5). Every variant shares one program
// (same shader patch, same cache key), compiled during Warmup. Hair cards and glasses keep their
// material: a mip bias on their alpha would thin the hair visibly.

import { DoubleSide, type Material, type Mesh, type MeshStandardMaterial, type Object3D, ShaderChunk, type Texture, type WebGLProgramParametersWithUniforms } from "three";
import { onInteriorEnvMap } from "../interior/surfaces";

const ANISOTROPY = 8;

const live = new Set<MeshStandardMaterial>();
let envMap: Texture | null = null;
onInteriorEnvMap((t) => {
  envMap = t;
  for (const m of live) {
    m.envMap = t;
    m.needsUpdate = true;
  }
});

function sharpen(t: Texture | null) {
  if (t && t.anisotropy !== ANISOTROPY) {
    t.anisotropy = ANISOTROPY;
    t.needsUpdate = true;
  }
}

/** Clones one avatar material and adjusts it for real-time rendering. */
export function prepareMaterial(source: Material): Material {
  const mat = source.clone() as MeshStandardMaterial;
  const name = source.name.toLowerCase();
  for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) sharpen(t);
  mat.metalness = 0;
  mat.roughness = mat.roughnessMap ? 1 : 0.78;
  mat.envMapIntensity = 0.45;
  if (name.endsWith("_opacity")) {
    mat.transparent = false;
    mat.alphaTest = 0.4;
    mat.depthWrite = true;
    mat.side = DoubleSide;
    mat.roughness = 0.6;
    return mat;
  } else if (name.endsWith("_glasses")) {
    mat.transparent = false;
    mat.alphaTest = 0.3;
    mat.side = DoubleSide;
    mat.roughness = 0.2;
    mat.envMapIntensity = 0.8;
  }
  mat.envMap = envMap;
  live.add(mat);
  mat.addEventListener("dispose", () => live.delete(mat));
  return mat;
}

/** Mip bias of far characters' textures. */
export const FAR_MIP_BIAS = 1.5;
const BIAS = FAR_MIP_BIAS.toFixed(1);
const FAR_CHUNKS = {
  map_fragment: ShaderChunk.map_fragment.replace("texture2D( map, vMapUv )", `texture2D( map, vMapUv, ${BIAS} )`),
  normal_fragment_maps: ShaderChunk.normal_fragment_maps.replaceAll("texture2D( normalMap, vNormalMapUv )", `texture2D( normalMap, vNormalMapUv, ${BIAS} )`),
  roughnessmap_fragment: ShaderChunk.roughnessmap_fragment.replace("texture2D( roughnessMap, vRoughnessMapUv )", `texture2D( roughnessMap, vRoughnessMapUv, ${BIAS} )`),
};

function patchFar(shader: WebGLProgramParametersWithUniforms) {
  for (const [chunk, code] of Object.entries(FAR_CHUNKS)) shader.fragmentShader = shader.fragmentShader.replace(`#include <${chunk}>`, code);
}
const farCacheKey = () => "polly-far-mip-bias";

const farVariants = new WeakMap<Material, Material>();

/**
 * The far variant of a material from `prepareMaterial`: the same material with mip-biased texture
 * sampling. Cached per material and disposed with it. Alpha-tested materials return themselves.
 */
export function farMaterial(near: Material): Material {
  if (near.alphaTest > 0) return near;
  let far = farVariants.get(near);
  if (!far) {
    const m = near.clone() as MeshStandardMaterial;
    m.onBeforeCompile = patchFar;
    m.customProgramCacheKey = farCacheKey;
    m.envMap = (near as MeshStandardMaterial).envMap;
    if (live.has(near as MeshStandardMaterial)) {
      live.add(m);
      m.addEventListener("dispose", () => live.delete(m));
    }
    near.addEventListener("dispose", () => m.dispose());
    farVariants.set(near, m);
    far = m;
  }
  return far;
}

/** One avatar mesh with its near (prepared) and far (mip-biased) materials. */
export type AvatarMesh = { mesh: Mesh; near: Material | Material[]; far: Material | Material[] };

/**
 * Prepares a cloned avatar for drawing: shadows on, no per-mesh frustum culling (the character
 * culls as a whole, by tier), prepared materials and their far variants. Used by `Character` and
 * by the warmup in preload.ts, so both build the same programs.
 */
export function prepareAvatar(root: Object3D): AvatarMesh[] {
  const out: AvatarMesh[] = [];
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const near = list.map(prepareMaterial);
    const far = near.map(farMaterial);
    mesh.material = Array.isArray(mesh.material) ? near : near[0];
    out.push({ mesh, near: mesh.material, far: Array.isArray(mesh.material) ? far : far[0] });
  });
  return out;
}
