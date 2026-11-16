// Colour grade for the island, applied in every material's tone-mapping step.
//
// React Three Fiber defaults to ACES Filmic, which pulls mid-tones toward grey and shifts
// saturated greens and blues, so the island read as dull. Instead: Khronos PBR Neutral (keeps
// base colours as authored), then vibrance (lifts muted colours more than already-vivid ones, so
// skin and highlights don't go neon) and contrast in the upper half only. The shadows keep a
// little lift: dark clothes, trunks and steel in shade read as dark, not as pure black holes.

import { CustomToneMapping, ShaderChunk } from "three";

export const TONE_MAPPING = CustomToneMapping;
export const EXPOSURE = 1.05;

// Vibrance was 0.32: enough to push sunlit lawns and foliage toward neon next to the glass towers.
// A touch less keeps colour clean and lets the whites and the sky's blue carry the image.
const VIBRANCE = 0.26;
const CONTRAST = 0.12;
/** Screen-space (gamma) level black is lifted to: shade stays deep, never a flat black. */
const BLACK_LIFT = 0.02;

const PLACEHOLDER = "vec3 CustomToneMapping( vec3 color ) { return color; }";

const gradeGLSL = /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  color = NeutralToneMapping( color );
  float luma = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
  float sat = max( color.r, max( color.g, color.b ) ) - min( color.r, min( color.g, color.b ) );
  color = mix( vec3( luma ), color, 1.0 + ${VIBRANCE.toFixed(3)} * ( 1.0 - sat ) );
  // In perceptual (gamma) space: contrast above mid-grey only (a smoothstep shoulder), so the
  // toe isn't crushed, then a small black lift so shade keeps detail.
  vec3 p = pow( clamp( color, 0.0, 1.0 ), vec3( 1.0 / 2.2 ) );
  vec3 s = p * p * ( 3.0 - 2.0 * p );
  p = mix( p, max( p, s ), ${CONTRAST.toFixed(3)} );
  p = p * ( 1.0 - ${BLACK_LIFT.toFixed(3)} ) + ${BLACK_LIFT.toFixed(3)};
  return pow( p, vec3( 2.2 ) );
}`;

if (!ShaderChunk.tonemapping_pars_fragment.includes(PLACEHOLDER)) {
  console.warn("[grade] three.js tone-mapping chunk changed; colour grade not applied");
} else {
  ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(PLACEHOLDER, gradeGLSL);
}
