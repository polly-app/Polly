// Colour grade for the island, applied in every material's tone-mapping step.
//
// React Three Fiber defaults to ACES Filmic, which pulls mid-tones toward grey and shifts
// saturated greens and blues, so the island read as dull. Instead: Khronos PBR Neutral (keeps
// base colours as authored), then vibrance (lifts muted colours more than already-vivid ones, so
// skin and highlights don't go neon) and a gentle S-curve for contrast.

import { CustomToneMapping, ShaderChunk } from "three";

export const TONE_MAPPING = CustomToneMapping;
export const EXPOSURE = 1.05;

const VIBRANCE = 0.32;
const CONTRAST = 0.1;

const PLACEHOLDER = "vec3 CustomToneMapping( vec3 color ) { return color; }";

const gradeGLSL = /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  color = NeutralToneMapping( color );
  float luma = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
  float sat = max( color.r, max( color.g, color.b ) ) - min( color.r, min( color.g, color.b ) );
  color = mix( vec3( luma ), color, 1.0 + ${VIBRANCE.toFixed(3)} * ( 1.0 - sat ) );
  // S-curve in perceptual (gamma) space so it pivots on screen mid-grey, pinned at 0 and 1.
  vec3 p = pow( clamp( color, 0.0, 1.0 ), vec3( 1.0 / 2.2 ) );
  p = mix( p, p * p * ( 3.0 - 2.0 * p ), ${CONTRAST.toFixed(3)} );
  return pow( p, vec3( 2.2 ) );
}`;

if (!ShaderChunk.tonemapping_pars_fragment.includes(PLACEHOLDER)) {
  console.warn("[grade] three.js tone-mapping chunk changed; colour grade not applied");
} else {
  ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(PLACEHOLDER, gradeGLSL);
}
