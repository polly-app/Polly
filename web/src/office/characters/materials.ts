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

import { DoubleSide, type Material, type MeshStandardMaterial, type Texture } from "three";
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
