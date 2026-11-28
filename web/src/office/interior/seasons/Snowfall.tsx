// Snow falling past the CEO office's glass: a ring of flakes just outside the octagon, drawn as
// one point cloud. Each flake falls and drifts in the shader from one time uniform and wraps back
// to the top, so the CPU only advances the clock, and only while the player is on the floor.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { BufferAttribute, BufferGeometry, ShaderMaterial } from "three";
import { keepCanvasAlpha } from "./blend";
import { mulberry32 } from "../../world/noise";

const VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uHeight;
uniform float uPixel;
uniform float uSpeed;
uniform float uSize;
varying float vFade;
void main() {
  vec3 p = position;
  float speed = (0.45 + 0.35 * fract(aSeed * 7.31)) * uSpeed;
  float y = mod(p.y - uTime * speed, uHeight) - 2.0;
  float sway = sin(uTime * (0.6 + fract(aSeed * 3.7)) + aSeed * 40.0) * 0.35;
  vec3 world = vec3(p.x + sway, y, p.z + cos(uTime * 0.5 + aSeed * 23.0) * 0.25);
  vec4 mv = modelViewMatrix * vec4(world, 1.0);
  float size = (0.035 + 0.035 * fract(aSeed * 13.1)) * uSize;
  gl_PointSize = size * uPixel / -mv.z;
  // Thin out at the top and the bottom of the band, so it never shows an edge.
  vFade = smoothstep(-2.0, 0.0, y) * (1.0 - smoothstep(uHeight - 2.8, uHeight - 2.0, y));
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
varying float vFade;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float a = (1.0 - r * r) * 0.9 * vFade;
  gl_FragColor = vec4(vec3(1.0), a);
}`;

export type SnowBand = {
  /** Inner and outer radius of the ring (metres from the floor's centre). */
  r0: number;
  r1: number;
  /** Height of the band above the floor (flakes fall from its top to 2 m under the floor). */
  height: number;
  count: number;
  /** Fall speed (1 is a steady outdoor snowfall) and flake size. */
  speed?: number;
  size?: number;
};

export function Snowfall({ band, live }: { band: SnowBand; live: boolean }) {
  const { geometry, material } = useMemo(() => {
    const rand = mulberry32(2412);
    const pos = new Float32Array(band.count * 3);
    const seed = new Float32Array(band.count);
    for (let i = 0; i < band.count; i++) {
      const a = rand() * Math.PI * 2;
      const r = band.r0 + (band.r1 - band.r0) * Math.sqrt(rand());
      pos.set([Math.cos(a) * r, rand() * (band.height + 2), Math.sin(a) * r], i * 3);
      seed[i] = rand();
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(pos, 3));
    geometry.setAttribute("aSeed", new BufferAttribute(seed, 1));
    const material = keepCanvasAlpha(new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 }, uHeight: { value: band.height + 2 }, uPixel: { value: 900 }, uSpeed: { value: band.speed ?? 1 }, uSize: { value: band.size ?? 1 } },
      transparent: true,
      depthWrite: false,
    }), false);
    return { geometry, material };
  }, [band]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  useFrame(({ size, gl }, dt) => {
    if (!live) return;
    material.uniforms.uTime.value += Math.min(dt, 0.1);
    material.uniforms.uPixel.value = size.height * gl.getPixelRatio() * 0.9;
  });
  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />;
}
