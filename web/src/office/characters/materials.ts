// Material tweaks for Rocketbox avatars (shown as authored, no recolouring):
// - hair and eyelash cards ("_opacity"): alpha-tested, so no transparency sorting problems
// - glasses ("_glasses"): frames and lenses share one alpha texture; alpha-test keeps lenses clear

import { DoubleSide, type Material, type MeshStandardMaterial } from "three";

/** Clones one avatar material and adjusts it for real-time rendering. */
export function prepareMaterial(source: Material): Material {
  const mat = source.clone() as MeshStandardMaterial;
  const name = source.name.toLowerCase();
  mat.roughness = 0.78;
  mat.metalness = 0;
  if (name.endsWith("_opacity")) {
    mat.transparent = false;
    mat.alphaTest = 0.4;
    mat.depthWrite = true;
    mat.side = DoubleSide;
    mat.roughness = 0.6;
  } else if (name.endsWith("_glasses")) {
    mat.transparent = false;
    mat.alphaTest = 0.3;
    mat.side = DoubleSide;
    mat.roughness = 0.2;
  }
  return mat;
}
