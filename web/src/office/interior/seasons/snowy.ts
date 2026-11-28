// Snow on a model: a copy of its material whose upward-facing surfaces turn to fresh snow, broken
// up by world-space noise so it settles in clumps, not as a flat white cap. One shader program for
// every snowy material (the same patch, the same key).

import type { MeshStandardMaterial } from "three";

const VERT_HEAD = /* glsl */ `varying vec3 vSnowPos;\n`;
const VERT_BODY = /* glsl */ `
vec4 snowWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
snowWp = instanceMatrix * snowWp;
#endif
vSnowPos = (modelMatrix * snowWp).xyz;
`;
const FRAG_HEAD = /* glsl */ `
varying vec3 vSnowPos;
uniform float uSnow;
float snowHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float snowNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(snowHash(i), snowHash(i + vec3(1,0,0)), f.x), mix(snowHash(i + vec3(0,1,0)), snowHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(snowHash(i + vec3(0,0,1)), snowHash(i + vec3(1,0,1)), f.x), mix(snowHash(i + vec3(0,1,1)), snowHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;
const FRAG_BODY = /* glsl */ `
vec3 snowUp = inverseTransformDirection(normal, viewMatrix);
float snowN = snowNoise(vSnowPos * 7.0) * 0.6 + snowNoise(vSnowPos * 23.0) * 0.4;
float snowAmt = smoothstep(0.0, 0.5, snowUp.y * 0.85 + (snowN - 0.5) * 0.7 + 0.12) * uSnow;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.94, 0.97), snowAmt);
roughnessFactor = mix(roughnessFactor, 0.62, snowAmt);
`;

/** Turns a material snowy in place; `amount` 0 to 1 is how heavily it has snowed. */
export function snowify(m: MeshStandardMaterial, amount = 1): MeshStandardMaterial {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = { value: amount };
    shader.vertexShader = VERT_HEAD + shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>\n${VERT_BODY}`);
    shader.fragmentShader = FRAG_HEAD + shader.fragmentShader.replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${FRAG_BODY}`);
  };
  m.customProgramCacheKey = () => "polly-snowy-1";
  return m;
}
