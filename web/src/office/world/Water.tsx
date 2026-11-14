// Ocean surface: gentle swell, depth-tinted colour (turquoise shallows to deep blue),
// reflection of the sky, a sun glitter path and animated shore foam. Depth comes from the
// terrain height map.

import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import { Color, PlaneGeometry, ShaderMaterial, UniformsLib, UniformsUtils } from "three";
import { atmosphereGLSL, atmosphereUniforms, noiseGLSL } from "./atmosphere";
import { getTerrain, HEIGHT_MAX, HEIGHT_MIN, TERRAIN_SIZE } from "./island";

const vertexShader = /* glsl */ `
#include <fog_pars_vertex>
uniform float uTime;
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  // Gentle swell from a few long waves in unrelated directions (no axis-aligned lattice).
  vec2 xz = world.xz;
  world.y += sin(dot(xz, vec2(0.043, 0.021)) + uTime * 0.8) * 0.1
           + sin(dot(xz, vec2(-0.019, 0.051)) - uTime * 0.65) * 0.08
           + sin(dot(xz, vec2(0.071, -0.047)) + uTime * 1.2) * 0.04;
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform sampler2D uHeight;
uniform float uSize;
uniform float uMinH;
uniform float uMaxH;
uniform vec3 uShallow;
uniform vec3 uMid;
uniform vec3 uDeep;
uniform vec3 uFoam;
varying vec3 vWorld;
#include <fog_pars_fragment>
${noiseGLSL}
${atmosphereGLSL}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

// Wind-wave normal from five octaves of gradient noise, each rotated and drifting at its own
// deep-water speed. Octaves smaller than a pixel are dropped instead of aliasing into grain;
// the slope they would have added is returned as roughness, which widens the sun's glitter.
vec3 waterNormal(vec2 p, float footprint, out float roughness) {
  vec2 g = vec2(0.0);
  roughness = 0.0;
  float lambda = 40.0;
  float ang = 0.4;
  const float SLOPE = 0.1;
  for (int i = 0; i < 5; i++) {
    float w = 1.0 - smoothstep(0.1 * lambda, 0.45 * lambda, footprint);
    if (w > 0.0) {
      float c = cos(ang);
      float s = sin(ang);
      mat2 R = mat2(c, -s, s, c);
      vec2 q = (R * p) / lambda + vec2(uTime * 1.25 / sqrt(lambda), 0.0);
      const float e = 0.08;
      float n0 = snoise(q);
      vec2 grad = vec2(snoise(q + vec2(e, 0.0)) - n0, snoise(q + vec2(0.0, e)) - n0) / e;
      g += (grad * R) * SLOPE * 0.35 * w;
    }
    roughness += (1.0 - w) * SLOPE * SLOPE;
    lambda *= 0.43;
    ang += 1.9;
  }
  return normalize(vec3(-g.x, 1.0, -g.y));
}

float groundAt(vec2 xz) {
  vec2 uv = xz / uSize + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return uMinH;
  return mix(uMinH, uMaxH, texture2D(uHeight, uv).r);
}

void main() {
  vec2 p = vWorld.xz;
  float depth = max(vWorld.y - groundAt(p), 0.0);
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 viewDir = toCam / dist;
  float footprint = length(fwidth(p));
  float lostSlope;
  vec3 n = waterNormal(p, footprint, lostSlope);

  // Body colour by depth, with light scattered up through wave faces turned toward the sun.
  vec3 body = mix(uShallow, uMid, smoothstep(0.0, 3.5, depth));
  body = mix(body, uDeep, smoothstep(3.5, 18.0, depth));
  body += uMid * 0.12 * max(dot(n, uSunDir), 0.0) * (1.0 - smoothstep(0.0, 18.0, depth) * 0.5);

  // Reflection of the actual sky (deep blue overhead, pale toward the horizon).
  float NdotV = max(dot(n, viewDir), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
  vec3 r = reflect(-viewDir, n);
  r.y = abs(r.y);
  vec3 col = mix(body, skyGradient(r), fres);

  // Sun glitter: sharp sparkles close up, a broad bright path toward the sun further out.
  float m2 = 0.0025 + lostSlope * 0.5;
  float shininess = 2.0 / m2 - 2.0;
  vec3 h = normalize(uSunDir + viewDir);
  float D = (shininess + 2.0) / 6.2832 * pow(max(dot(n, h), 0.0), shininess);
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(h, viewDir), 0.0), 5.0);
  col += uSunColor * D * F * 2.2 * smoothstep(0.0, 0.05, uSunDir.y);

  // Thin foam line at the waterline plus a couple of lapping bands just offshore.
  float shore = 1.0 - smoothstep(0.0, 0.3, depth);
  float bands = smoothstep(0.82, 0.97, sin(depth * 9.0 - uTime * 1.6 + vnoise(p * 0.25) * 3.0) * 0.5 + 0.5)
              * (1.0 - smoothstep(0.1, 1.1, depth));
  float grain = vnoise(p * 2.2 + uTime * 0.25) * 0.6 + vnoise(p * 5.0 - uTime * 0.3) * 0.4;
  float foam = clamp(shore * 0.85 + bands * 0.6, 0.0, 1.0) * smoothstep(0.3, 0.65, grain + shore * 0.25);
  col = mix(col, uFoam, foam);

  float alpha = mix(0.35, 1.0, smoothstep(0.0, 5.0, depth));
  alpha = max(alpha, max(foam, fres * 0.8));
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #ifdef USE_FOG
    // Same haze as the sky's horizon, warmer toward the sun.
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(-viewDir), fogFactor);
    gl_FragColor.a = mix(gl_FragColor.a, 1.0, fogFactor);
  #endif
}
`;

export function Water() {
  const geometry = useMemo(() => {
    // Ocean out to 40 km so its edge is never on screen. Vertices are dense near the island
    // (~23 m apart) and spread out with distance, where fog hides the detail anyway.
    const g = new PlaneGeometry(2, 2, 320, 320).rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const stretch = (s: number) => Math.sign(s) * (3750 * Math.abs(s) + 36250 * s ** 4);
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, stretch(pos.getX(i)), 0, stretch(pos.getZ(i)));
    g.computeBoundingSphere();
    return g;
  }, []);
  const material = useMemo(() => {
    const m = new ShaderMaterial({
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        atmosphereUniforms(),
        {
          uTime: { value: 0 },
          uHeight: { value: null },
          uSize: { value: TERRAIN_SIZE },
          uMinH: { value: HEIGHT_MIN },
          uMaxH: { value: HEIGHT_MAX },
          uShallow: { value: new Color("#5fd6c8") },
          uMid: { value: new Color("#1f9bb8") },
          uDeep: { value: new Color("#0d4f7c") },
          uFoam: { value: new Color("#f4f8f7") },
        },
      ]),
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    // Assigned after merge: merge() clones uniform values, and the clone would not upload.
    m.uniforms.uHeight.value = getTerrain().heightTexture;
    return m;
  }, []);

  useFrame((_, dt) => {
    material.uniforms.uTime.value += dt;
  });

  return <mesh geometry={geometry} material={material} renderOrder={1} />;
}
