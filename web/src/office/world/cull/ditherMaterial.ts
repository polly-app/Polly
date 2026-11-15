// Screen-door dither for LOD crossfades. A material patched here reads a per-instance float
// `aDither` (see `ditherCode` in lodSelect.ts) and discards pixels by a 4x4 Bayer threshold. Two
// LOD levels drawn with complementary codes cover each pixel exactly once, so a transition is a
// fine-grained blend with no transparency sorting and no double-drawn pixels.
//
// One program per material: the attribute is always present (0 draws everything), so the same
// program serves the steady state and the transition. The patch chains any existing
// `onBeforeCompile` (the foliage sway) and keeps it in the program cache key.

import type { Material, WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { BAYER4 } from "./lodSelect";

export const DITHER_ATTRIBUTE = "aDither";

export const ditherGLSL = /* glsl */ `
varying float vDither;
const float POLLY_BAYER[16] = float[16](${BAYER4.map((v) => v.toFixed(1)).join(", ")});
bool pollyDitherDiscard(float code) {
  if (code == 0.0) return false;
  ivec2 q = ivec2(mod(gl_FragCoord.xy, 4.0));
  float b = (POLLY_BAYER[q.x + q.y * 4] + 0.5) / 16.0;
  return code > 0.0 ? b >= 1.0 - code : b < -code;
}
`;

const patched = new WeakSet<Material>();

/** Patches the material in place (idempotent). Returns it. */
export function applyDither<M extends Material>(material: M): M {
  if (patched.has(material)) return material;
  patched.add(material);
  const prev = material.onBeforeCompile;
  const prevKey = prev.toString();
  material.onBeforeCompile = function (this: Material, shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) {
    prev.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float ${DITHER_ATTRIBUTE};\nvarying float vDither;`)
      .replace("void main() {", `void main() {\n\tvDither = ${DITHER_ATTRIBUTE};`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${ditherGLSL}`)
      .replace("void main() {", "void main() {\n\tif ( pollyDitherDiscard( vDither ) ) discard;");
  };
  material.customProgramCacheKey = () => `${prevKey}|polly-dither-1`;
  material.needsUpdate = true;
  return material;
}
