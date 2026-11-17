// A puff of dust where the player leaves and where it lands. One instanced mesh of camera-facing
// quads with a tiny shader and no texture; the whole motion is worked out in the vertex shader
// from one uniform, so a burst costs one draw call and one number per frame. A burst is mounted
// only while it plays (MapScene.tsx) and removes itself when it is done.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, InstancedBufferAttribute, InstancedBufferGeometry, NormalBlending, PlaneGeometry, ShaderMaterial } from "three";
import { brand } from "../../shared/brand";
import type { Theme } from "../interior/themes";
import { mulberry32 } from "../world/noise";
import { type DustBurst, mapUi } from "./mapUi";

/** Puffs per burst. */
export const DUST_COUNT = 14;
/** Seconds a burst plays: leaving is quicker than landing. Both stay well under a second. */
export const DUST_SECONDS = { leave: 0.42, land: 0.56 } as const;

const VERTEX = /* glsl */ `
  attribute vec3 aDir;
  attribute vec2 aRand;
  uniform float uT;
  uniform float uSpread;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    float t = clamp(uT, 0.0, 1.0);
    // Fast out, then it hangs and settles.
    float ease = 1.0 - pow(1.0 - t, 3.0);
    vec3 centre = vec3(aDir.x, 0.0, aDir.z) * (0.18 + uSpread * ease * (0.55 + 0.45 * aRand.x));
    centre.y = 0.16 + aDir.y * ease * (0.5 + 0.9 * aRand.y);
    float size = mix(0.22, 0.78, ease) * (0.65 + 0.7 * aRand.y);
    vec4 mv = modelViewMatrix * vec4(centre, 1.0);
    mv.xy += position.xy * size;
    gl_Position = projectionMatrix * mv;
    vUv = uv;
    vFade = smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.3, 1.0, t)) * (0.7 + 0.3 * aRand.x);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uEdge;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.35, 1.0, d)) * vFade * 0.82;
    if (a < 0.004) discard;
    gl_FragColor = vec4(mix(uCore, uEdge, smoothstep(0.1, 0.95, d)), a);
    #include <colorspace_fragment>
  }
`;

let shared: InstancedBufferGeometry | null = null;

/** The quads of a burst: the same for every burst, built once. */
function dustGeometry(): InstancedBufferGeometry {
  if (shared) return shared;
  const quad = new PlaneGeometry(1, 1);
  const g = new InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute("position", quad.getAttribute("position"));
  g.setAttribute("uv", quad.getAttribute("uv"));
  const rng = mulberry32(4711);
  const dir = new Float32Array(DUST_COUNT * 3);
  const rand = new Float32Array(DUST_COUNT * 2);
  for (let i = 0; i < DUST_COUNT; i++) {
    // Evenly round the feet, with a little jitter, rising as they go.
    const a = ((i + rng() * 0.6) / DUST_COUNT) * Math.PI * 2;
    dir[i * 3] = Math.cos(a);
    dir[i * 3 + 1] = 0.35 + rng() * 0.65;
    dir[i * 3 + 2] = Math.sin(a);
    rand[i * 2] = rng();
    rand[i * 2 + 1] = rng();
  }
  g.setAttribute("aDir", new InstancedBufferAttribute(dir, 3));
  g.setAttribute("aRand", new InstancedBufferAttribute(rand, 2));
  g.instanceCount = DUST_COUNT;
  shared = g;
  return g;
}

/** The dust material. Every burst's material has the same shader, so the program is compiled once. */
export function dustMaterial(theme: Theme, kind: DustBurst["kind"]): ShaderMaterial {
  // Pale dust by day; lilac smoke in the Halloween theme.
  const core = new Color(theme === "halloween" ? brand.lilac : brand.white);
  const edge = new Color(theme === "halloween" ? brand.purple : brand.lilac);
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { uT: { value: 0 }, uSpread: { value: kind === "land" ? 1.05 : 0.8 }, uCore: { value: core }, uEdge: { value: edge } },
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    toneMapped: false,
  });
}

/** A mesh with the dust shader, for compiling the program ahead of the first burst. */
export const dustProbeGeometry = dustGeometry;

export function DustEffect({ burst, theme }: { burst: DustBurst; theme: Theme }) {
  const geometry = useMemo(dustGeometry, []);
  const material = useMemo(() => dustMaterial(theme, burst.kind), [theme, burst.kind]);
  useEffect(() => () => material.dispose(), [material]);
  const t = useRef(0);
  // Dev only: `window.__mapDustSlow = 10` stretches a burst so it can be looked at.
  const slow = import.meta.env.DEV ? ((window as unknown as { __mapDustSlow?: number }).__mapDustSlow ?? 1) : 1;
  useFrame((_, dt) => {
    t.current += Math.min(dt, 0.1) / (DUST_SECONDS[burst.kind] * slow);
    material.uniforms.uT.value = t.current;
    if (t.current >= 1) mapUi.endBurst(burst.id);
  });
  // No frustum test: the quads are moved in the shader, and the burst is always next to the camera's target.
  return <mesh geometry={geometry} material={material} position={[burst.x, burst.y, burst.z]} frustumCulled={false} renderOrder={20} />;
}
