// Shader patch that blends the two sun shadow maps (Requirement 11.6, 11.7).
//
// The ShadowSystem mounts two directional lights that cast shadows, in this order: the cascade
// light (index 0: carries the sun's light, its map is the 2048² Shadow_Cascade) and the static
// light (index 1: intensity 0, its map is the 4096² Static_Shadow_Map). three.js sorts
// shadow-casting lights first and keeps scene order among them, so these are directional shadow
// slots 0 and 1 whenever no other directional light casts shadows.
//
// When exactly two directional shadows exist, light 0's shadow factor becomes
//   mix(static, cascade, w),  w = smoothstep(0, band, distance to the cascade's edge)
// with the edge distance read from light 0's own shadow coordinate (the cascade is a fixed
// 2 * halfExtent metres wide, so a band in metres is a constant in shadow-map UV). Each map is
// only sampled where its weight is non-zero. Light 1 adds no light and samples nothing. With any
// other count the stock code runs unchanged.
//
// The patch edits three.js's ShaderChunk once, at import, before any program compiles.

import { ShaderChunk } from "three";
import { CASCADE } from "./cascadeFit";

const BAND_UV = CASCADE.band / (2 * CASCADE.halfExtent);

const ORIGINAL =
  "directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;";

const REPLACEMENT = /* glsl */ `
		#if ( NUM_DIR_LIGHT_SHADOWS == 2 ) && ( UNROLLED_LOOP_INDEX == 0 )
		directLight.color *= ( directLight.visible && receiveShadow ) ? pollySunShadow() : 1.0;
		#elif ( NUM_DIR_LIGHT_SHADOWS == 2 ) && ( UNROLLED_LOOP_INDEX == 1 )
		// The static map's light carries no light; its map is read through light 0.
		#else
		${ORIGINAL}
		#endif`;

const FUNCTION = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2
	float pollySunShadow() {
		vec3 c = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w;
		float edge = min( min( c.x, 1.0 - c.x ), min( c.y, 1.0 - c.y ) );
		float w = smoothstep( 0.0, ${BAND_UV.toFixed(6)}, edge );
		float cascade = 1.0;
		float stat = 1.0;
		if ( w > 0.0 ) cascade = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
		if ( w < 1.0 ) stat = getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] );
		return mix( stat, cascade, w );
	}
#endif
`;

let installed = false;

/** Installs the patch (idempotent). Returns false if three.js's chunk no longer matches. */
export function installShadowChunks(): boolean {
  if (installed) return true;
  const lights = ShaderChunk.lights_fragment_begin;
  if (!lights.includes(ORIGINAL)) {
    if (import.meta.env.DEV) console.warn("[shadows] lights_fragment_begin changed; the cascade blend is not installed");
    return false;
  }
  ShaderChunk.lights_fragment_begin = lights.replace(ORIGINAL, REPLACEMENT);
  ShaderChunk.shadowmap_pars_fragment = ShaderChunk.shadowmap_pars_fragment + FUNCTION;
  installed = true;
  return true;
}

installShadowChunks();
