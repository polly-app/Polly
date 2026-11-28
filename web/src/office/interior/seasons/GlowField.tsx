// Soft light without live lights (the interior's rule: no new lights, bake or glow): every candle
// flame, bulb halo, lantern core and floor light pool of the seasonal decor is one quad in a single
// instanced draw. A glow either faces the camera (a halo) or lies flat on the floor (a pool of
// light). Flames flicker and bulbs twinkle in the shader from one time uniform; nothing else
// changes per frame.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { keepCanvasAlpha } from "./blend";
import { Color, InstancedBufferAttribute, InstancedBufferGeometry, PlaneGeometry, ShaderMaterial } from "three";

/** How a glow moves: steady, a candle's flicker, a fairy light's slow twinkle, or a cauldron's swell. */
export type GlowMode = "steady" | "flicker" | "twinkle" | "swell";
const MODE: Record<GlowMode, number> = { steady: 0, flicker: 1, twinkle: 2, swell: 3 };

export type Glow = {
  x: number;
  y: number;
  z: number;
  /** Width and height of the quad in metres (a flame is taller than wide). */
  w: number;
  h?: number;
  /** Linear colour; values over 1 read brighter (the glow is not tone mapped). */
  color: string;
  strength?: number;
  mode?: GlowMode;
  /** Lies on the floor (a light pool) instead of facing the camera. */
  flat?: boolean;
  /** Lies on a wall facing this way (radians about +y): a wash of light up a column or the Core. */
  wall?: number;
  /** Offsets the flicker or twinkle, so neighbours never pulse together. */
  phase?: number;
};

const VERT = /* glsl */ `
attribute vec3 aOffset;
attribute vec3 aColor;
attribute vec4 aShape; // w, h, mode, phase
attribute float aFlat;
attribute float aYaw;
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying float vAmp;
varying float vFlat;
void main() {
  vUv = uv - 0.5;
  vFlat = aFlat;
  float mode = aShape.z;
  float ph = aShape.w;
  float amp = 1.0;
  if (mode > 0.5 && mode < 1.5) {
    amp = 0.84 + 0.09 * sin(uTime * 8.3 + ph * 7.0) + 0.07 * sin(uTime * 21.7 + ph * 13.0);
  } else if (mode > 1.5 && mode < 2.5) {
    amp = 0.45 + 0.55 * smoothstep(-0.4, 1.0, sin(uTime * 1.15 + ph * 6.2831));
  } else if (mode > 2.5) {
    amp = 0.8 + 0.2 * sin(uTime * 1.7 + ph * 3.0);
  }
  vAmp = amp;
  vColor = aColor;
  if (aFlat > 1.5) {
    vec3 side = vec3(cos(aYaw), 0.0, -sin(aYaw));
    vec4 world = modelMatrix * vec4(aOffset + side * position.x * aShape.x + vec3(0.0, position.y * aShape.y, 0.0), 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
  } else if (aFlat > 0.5) {
    vec4 world = modelMatrix * vec4(aOffset + vec3(position.x * aShape.x, 0.0, -position.y * aShape.y), 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
  } else {
    vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
    mv.xy += position.xy * aShape.xy;
    gl_Position = projectionMatrix * mv;
  }
}`;

const FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
varying float vAmp;
varying float vFlat;
void main() {
  float r = length(vUv) * 2.0;
  if (r > 1.0) discard;
  float a;
  if (vFlat > 0.5) {
    a = pow(1.0 - r, 2.2);
  } else {
    float core = exp(-r * r * 22.0);
    float halo = exp(-r * r * 4.0) * 0.32;
    a = (core + halo) * (1.0 - smoothstep(0.8, 1.0, r));
  }
  gl_FragColor = vec4(vColor * a * vAmp, 1.0);
}`;

/** The shared material: one program for every glow of both seasons. */
let material: ShaderMaterial | null = null;
export function glowMaterial(): ShaderMaterial {
  material ??= keepCanvasAlpha(
    new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
    true,
  );
  return material;
}

export function glowGeometry(glows: readonly Glow[]): InstancedBufferGeometry {
  // Its own quad, so disposing one field never frees another's buffers.
  const quad = new PlaneGeometry(1, 1);
  const g = new InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute("position", quad.getAttribute("position"));
  g.setAttribute("uv", quad.getAttribute("uv"));
  const offset = new Float32Array(glows.length * 3);
  const color = new Float32Array(glows.length * 3);
  const shape = new Float32Array(glows.length * 4);
  const flat = new Float32Array(glows.length);
  const yaw = new Float32Array(glows.length);
  const c = new Color();
  glows.forEach((p, i) => {
    offset.set([p.x, p.y, p.z], i * 3);
    c.set(p.color).multiplyScalar(p.strength ?? 1);
    color.set([c.r, c.g, c.b], i * 3);
    shape.set([p.w, p.h ?? p.w, MODE[p.mode ?? "steady"], p.phase ?? (i * 0.6180339) % 1], i * 4);
    flat[i] = p.wall !== undefined ? 2 : p.flat ? 1 : 0;
    yaw[i] = p.wall ?? 0;
  });
  g.setAttribute("aOffset", new InstancedBufferAttribute(offset, 3));
  g.setAttribute("aColor", new InstancedBufferAttribute(color, 3));
  g.setAttribute("aShape", new InstancedBufferAttribute(shape, 4));
  g.setAttribute("aFlat", new InstancedBufferAttribute(flat, 1));
  g.setAttribute("aYaw", new InstancedBufferAttribute(yaw, 1));
  g.instanceCount = glows.length;
  return g;
}

/** Advances the glows' clock while `live` (the floor the player is on); frozen otherwise. */
export function useGlowClock(live: boolean): void {
  useFrame((_, dt) => {
    if (live) glowMaterial().uniforms.uTime.value += Math.min(dt, 0.1);
  });
}

export function GlowField({ glows, renderOrder = 4 }: { glows: readonly Glow[]; renderOrder?: number }) {
  const geometry = useMemo(() => glowGeometry(glows), [glows]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  if (glows.length === 0) return null;
  return <mesh geometry={geometry} material={glowMaterial()} frustumCulled={false} renderOrder={renderOrder} />;
}
