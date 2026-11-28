// Low fog rolling over the CEO office floor (Halloween): two thin layers of drifting noise just
// above the floor, thicker in the corners and by the walls, thinning toward the middle so the
// walk stays clear. Two draws; the drift advances only while the player is in the room.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Color, DoubleSide, PlaneGeometry, ShaderMaterial } from "three";
import { keepCanvasAlpha } from "./blend";

const VERT = /* glsl */ `
varying vec2 vXZ;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vXZ = position.xz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uSeed;
varying vec2 vXZ;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { v += a * n2(p); p = p * 2.03 + 3.1; a *= 0.5; } return v; }
void main() {
  vec2 p = vXZ * 0.32;
  float d = fbm(p + vec2(uTime * 0.05, uTime * 0.03)) * 0.65 + fbm(p * 1.7 - vec2(uTime * 0.04, -uTime * 0.02)) * 0.35;
  float r = length(vXZ) / 10.0;
  float edge = smoothstep(0.35, 0.95, r) * (1.0 - smoothstep(0.97, 1.02, r));
  float a = smoothstep(0.3, 0.75, d) * (0.45 + 0.55 * edge) * uAlpha;
  gl_FragColor = vec4(uColor, a);
}`;

function fogMaterial(color: string, alpha: number, seed: number) {
  return keepCanvasAlpha(new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uTime: { value: 0 }, uColor: { value: new Color(color) }, uAlpha: { value: alpha }, uSeed: { value: seed } },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  }), false);
}

export function FloorFog({ color, live }: { color: string; live: boolean }) {
  const geometry = useMemo(() => new PlaneGeometry(21, 21).rotateX(-Math.PI / 2), []);
  const layers = useMemo(() => [fogMaterial(color, 0.85, 0), fogMaterial(color, 0.5, 17.3)], [color]);
  useEffect(
    () => () => {
      geometry.dispose();
      layers.forEach((m) => m.dispose());
    },
    [geometry, layers],
  );
  useFrame((_, dt) => {
    if (!live) return;
    for (const m of layers) m.uniforms.uTime.value += Math.min(dt, 0.1);
  });
  return (
    <>
      <mesh geometry={geometry} material={layers[0]} position={[0, 0.09, 0]} renderOrder={3} />
      <mesh geometry={geometry} material={layers[1]} position={[0, 0.32, 0]} renderOrder={3} />
    </>
  );
}
