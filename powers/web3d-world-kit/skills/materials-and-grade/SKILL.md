---
name: "materials-and-grade"
description: "Make a three.js or React Three Fiber world look vivid and expensive: replace dull ACES with Khronos PBR Neutral plus a small colour grade, sun and sky fill values, matte versus gloss surfaces, glass without transmission, environment maps and reflection probes. Use when a scene looks dull, flat, plastic, or too dark, or when adding glass, water or sky."
license: "MIT"
metadata:
  author: "AdithyaVardhanReddyM"
  version: "1.0.0"
---

# Materials and colour grade

## Overview

Most of the "expensive" look comes from tone mapping, light balance and matte-versus-gloss
contrast, not from polygons.

## 1. Tone mapping and grade

R3F defaults to ACES Filmic, which greys mid-tones and shifts saturated greens and blues. Use
Khronos PBR Neutral, then a small grade inside the tone-mapping step (no extra pass):

```ts
import { CustomToneMapping, ShaderChunk } from "three";

const VIBRANCE = 0.26;   // 0.32 turned lawns neon
const CONTRAST = 0.12;   // above mid-grey only: a full S-curve crushed shadows ~15%
const BLACK_LIFT = 0.02; // shade keeps detail instead of pure black
const PLACEHOLDER = "vec3 CustomToneMapping( vec3 color ) { return color; }";

ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(PLACEHOLDER, /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  color = NeutralToneMapping( color );
  float luma = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
  float sat = max( color.r, max( color.g, color.b ) ) - min( color.r, min( color.g, color.b ) );
  color = mix( vec3( luma ), color, 1.0 + ${VIBRANCE.toFixed(3)} * ( 1.0 - sat ) );
  vec3 p = pow( clamp( color, 0.0, 1.0 ), vec3( 1.0 / 2.2 ) );
  vec3 s = p * p * ( 3.0 - 2.0 * p );
  p = mix( p, max( p, s ), ${CONTRAST.toFixed(3)} );
  p = p * ( 1.0 - ${BLACK_LIFT.toFixed(3)} ) + ${BLACK_LIFT.toFixed(3)};
  return pow( p, vec3( 2.2 ) );
}`);

// <Canvas gl={{ toneMapping: CustomToneMapping, toneMappingExposure: 1.05 }}>
```

Run this before any material compiles (import it first). If the placeholder is not found,
three.js changed the chunk: warn, don't fail. The grade is global: tune interiors against it.

## 2. Outdoor light

| Light | Value | Note |
| --- | --- | --- |
| Sun | 62 degrees elevation, intensity ~2.7 | Near noon: short shadows |
| Hemisphere fill | sky `#dde8f4`, ground `#8f9670`, 1.5 | A very blue fill tints dark colours navy |
| Sky and sea | One shared definition | No seam at the horizon |

## 3. Matte versus gloss

| Surface | Roughness | Env intensity |
| --- | --- | --- |
| Plaster, fabric | 1.0 | 0.3 |
| Wood slats | 0.9 | 0.6 |
| Oak | 0.85 | 0.9 |
| Leather | 0.8 | 0.7 |
| Powder-coat | 0.5 | 0.8 |
| Stone | 0.45 | 1.0 |
| Metal | 0.32 | 1.0 |
| White lacquer top | 0.26 | 1.0 |
| Brass | 0.25 | 1.2 |
| Lacquer | 0.18 | 1.0 |
| Glass | 0.05 | 1.4 |

## 4. Glass, water, sky

- **No `transmission`** in a world: three.js renders the whole scene again for it, every frame it is visible. Use `MeshStandardMaterial` with env reflections, slim mullions, clear or frosted bands.
- **Mirror glass** samples the env map at mip level 0; higher levels are blurred.
- **Tower glass:** one small cube probe per building (256, half float), parallax-corrected; darken and desaturate reflected ground (fixes "murky green" towers).
- **Sky env:** capture a PMREM once (and on theme change), not every frame. Keep it off `scene.environment` if interiors need their own env.
- **Water:** gradient-noise normals at several rotated scales; axis-aligned sines make a grid pattern.
- **Clouds:** sprite and 2D noise clouds looked painted; a raymarched volume looked real (and costs: its step count is the knob).

## 5. Don't recompile

- Same shader defines in every area and theme: switch with uniforms and textures, so walking in or switching theme compiles nothing.
- Characters indoors and outdoors: blend light by a uniform; swapping env maps per area recompiled on walk-in.

## Don't

- Don't go back to ACES, and don't add a second grade pass.
- Don't use `transmission` or physical glass in the world.
- Don't change material defines between areas or themes.
