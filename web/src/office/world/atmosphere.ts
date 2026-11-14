// Shared sky model: sun direction, sky colours and GLSL used by both the sky dome and the sea,
// so the water reflects the same sky that is drawn above it and both fade into the same haze.

import { Color, MathUtils, Vector3 } from "three";

// Late-afternoon sun, 13° above the horizon: low enough to sit in view when the camera looks
// out to sea, high enough to keep the island well lit. Azimuth is behind the default camera.
const SUN_ELEVATION = MathUtils.degToRad(13);
const SUN_AZIMUTH = Math.atan2(160, 320);
export const SUN_DIRECTION = new Vector3(
  Math.cos(SUN_ELEVATION) * Math.cos(SUN_AZIMUTH),
  Math.sin(SUN_ELEVATION),
  Math.cos(SUN_ELEVATION) * Math.sin(SUN_AZIMUTH),
);
/** Where the directional light sits (the shadow camera looks from here at the origin). */
export const SUN_POSITION = SUN_DIRECTION.clone().multiplyScalar(1000);

export function atmosphereUniforms() {
  return {
    uSunDir: { value: SUN_DIRECTION.clone() },
    uZenith: { value: new Color(0.045, 0.15, 0.5) },
    uHorizon: { value: new Color(0.5, 0.65, 0.82) },
    uSunColor: { value: new Color(1.0, 0.86, 0.68) },
    // Warm brightening of the haze toward the sun (output space, added to the fog colour).
    uHazeSun: { value: new Color(0.1, 0.07, 0.02) },
  };
}

/** Ashima 2D simplex noise (MIT), returns roughly -1..1. Gradient noise, so no grid artefacts. */
export const noiseGLSL = /* glsl */ `
vec3 permute289(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute289(permute289(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
`;

/**
 * skyGradient(dir): linear sky radiance (before tone mapping) without clouds or the sun disc.
 * hazeColor(dir): the fog colour for a view direction, warmer toward the sun (after tone mapping,
 * the same space three.js applies fog in). Needs <fog_pars_fragment> included first.
 */
export const atmosphereGLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uHazeSun;

vec3 skyGradient(vec3 dir) {
  float h = clamp(dir.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.3));
  float c = max(dot(dir, uSunDir), 0.0);
  // Mie forward scattering: a broad warm brightening around the sun, stronger near the horizon.
  col += uSunColor * (0.08 * pow(c, 5.0) + 0.3 * pow(c, 40.0)) * (1.0 - 0.5 * h);
  return col;
}

vec3 hazeColor(vec3 dir) {
  vec2 d = normalize(dir.xz + vec2(1e-5));
  float c = max(dot(d, normalize(uSunDir.xz)), 0.0);
  #ifdef USE_FOG
    return fogColor + uHazeSun * (pow(c, 4.0) + 0.8 * pow(c, 24.0));
  #else
    return uHorizon;
  #endif
}
`;
