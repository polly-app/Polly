// Per-character material tweaks for Rocketbox avatars:
// - body: each garment (top, bottom, shoes) can take a chosen colour. A per-avatar mask texture
//   (made offline by scripts/characters/garment_masks.py) says which texels belong to which garment,
//   so colours never leak between garments or onto skin. The new colour keeps the fabric's shading
//   and detail by scaling it with the texel's brightness relative to the garment's average.
// - hair ("opacity" material, also eyelashes): alpha-tested cards, natural colour.
// Uniforms are per character, so appearance edits are instant and never recompile shaders.

import { Color, DoubleSide, type Material, MeshStandardMaterial, type Texture, Vector3 } from "three";

export type OutfitUniforms = {
  uMask: { value: Texture | null };
  uTopColor: { value: Color };
  uBottomColor: { value: Color };
  uShoesColor: { value: Color };
  /** 1 where a garment is recoloured, 0 to keep the original texture (x top, y bottom, z shoes). */
  uUse: { value: Vector3 };
  /** Each garment's average linear luminance, from the mask metadata. */
  uLum: { value: Vector3 };
};

const COLORIZE_GLSL = /* glsl */ `
// Paint a texel with a target colour, keeping its light and dark detail relative to the garment.
vec3 pollyColorize(vec3 c, vec3 target, float avgLum) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float ratio = clamp(l / max(avgLum, 0.004), 0.15, 2.2);
  return target * mix(1.0, ratio, 0.85);
}
`;

const OUTFIT_GLSL = /* glsl */ `
uniform sampler2D uMask;
uniform vec3 uTopColor;
uniform vec3 uBottomColor;
uniform vec3 uShoesColor;
uniform vec3 uUse;
uniform vec3 uLum;
${COLORIZE_GLSL}
vec3 pollyOutfit(vec3 c, vec2 uv) {
  vec3 m = texture2D(uMask, uv).rgb * uUse;
  c = mix(c, pollyColorize(c, uTopColor, uLum.x), m.r);
  c = mix(c, pollyColorize(c, uBottomColor, uLum.y), m.g);
  c = mix(c, pollyColorize(c, uShoesColor, uLum.z), m.b);
  return c;
}
`;

function patch(mat: MeshStandardMaterial, key: string, uniforms: Record<string, { value: unknown }>, glsl: string, apply: string) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${glsl}`)
      .replace("#include <map_fragment>", `#include <map_fragment>\n${apply}`);
  };
  mat.customProgramCacheKey = () => key;
}

/** Clones and prepares one avatar material; returns the uniforms that drive it (if any). */
export function prepareMaterial(source: Material): {
  material: Material;
  outfit?: OutfitUniforms;
} {
  const mat = source.clone() as MeshStandardMaterial;
  const name = source.name.toLowerCase();
  mat.roughness = 0.78;
  mat.metalness = 0;

  if (name.endsWith("_body")) {
    const outfit: OutfitUniforms = {
      uMask: { value: null },
      uTopColor: { value: new Color() },
      uBottomColor: { value: new Color() },
      uShoesColor: { value: new Color() },
      uUse: { value: new Vector3() },
      uLum: { value: new Vector3(0.2, 0.2, 0.2) },
    };
    patch(mat, "polly-outfit", outfit, OUTFIT_GLSL, "diffuseColor.rgb = pollyOutfit(diffuseColor.rgb, vMapUv);");
    return { material: mat, outfit };
  }
  if (name.endsWith("_opacity")) {
    // Hair and eyelash cards: alpha-tested (no sorting problems), visible from both sides.
    mat.transparent = false;
    mat.alphaTest = 0.4;
    mat.depthWrite = true;
    mat.side = DoubleSide;
    mat.roughness = 0.6;
    return { material: mat };
  }
  if (name.endsWith("_glasses")) {
    // Frames and lenses share one alpha texture; alpha-test keeps lenses see-through.
    mat.transparent = false;
    mat.alphaTest = 0.3;
    mat.side = DoubleSide;
    mat.roughness = 0.2;
  }
  return { material: mat };
}
