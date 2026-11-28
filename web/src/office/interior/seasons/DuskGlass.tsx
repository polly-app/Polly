// Evening on the CEO office's glass: a tint just inside every pane, darker toward the top, so the
// noon sky outside reads as dusk and the room's candles, pumpkins and fairy lights carry it. Eight
// quads, one draw, no lights. The world outside is untouched.

import { useEffect, useMemo } from "react";
import { BufferAttribute, BufferGeometry, Color, ShaderMaterial } from "three";
import { keepCanvasAlpha } from "./blend";

const VERT = /* glsl */ `
varying float vH;
varying vec2 vW;
void main() {
  vH = uv.y;
  vW = vec2(position.x + position.z, position.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uBottom;
uniform float uAlphaTop;
uniform float uAlphaBottom;
uniform float uFrost;
varying float vH;
varying vec2 vW;
float fh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float t = smoothstep(0.0, 1.0, vH);
  vec3 col = mix(uBottom, uTop, t);
  float a = mix(uAlphaBottom, uAlphaTop, t);
  if (uFrost > 0.0) {
    // Frost feathering up from the sill in ferny, uneven tongues.
    float n = fn(vW * vec2(3.0, 5.0)) * 0.6 + fn(vW * vec2(11.0, 17.0)) * 0.4;
    float edge = 0.55 + n * 0.75;
    float f = smoothstep(edge, edge - 0.45, vW.y) * uFrost;
    col = mix(col, vec3(0.93, 0.96, 1.0), f);
    a = max(a, f * 0.85);
  }
  gl_FragColor = vec4(col, a);
}`;

export type Dusk = { top: string; bottom: string; alphaTop: number; alphaBottom: number; /** Frost up the bottom of the panes (0 to 1). */ frost?: number };

/** The wall octagon's corners (HQ-local, metres), inset to sit just inside the glass. */
function corners(half: number, diag: number, inset: number): [number, number][] {
  const h = half - inset;
  const k = diag - inset * Math.SQRT2 - h;
  return [
    [h, -k], [h, k], [k, h], [-k, h],
    [-h, k], [-h, -k], [-k, -h], [k, -h],
  ];
}

export function DuskGlass({ dusk, half, diag, height }: { dusk: Dusk; half: number; diag: number; height: number }) {
  const geometry = useMemo(() => {
    const c = corners(half, diag, 0.13);
    const pos: number[] = [];
    const uv: number[] = [];
    for (let i = 0; i < c.length; i++) {
      const [ax, az] = c[i];
      const [bx, bz] = c[(i + 1) % c.length];
      pos.push(ax, 0, az, bx, 0, bz, bx, height, bz, ax, 0, az, bx, height, bz, ax, height, az);
      uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    return g;
  }, [half, diag, height]);
  const material = useMemo(
    () =>
      keepCanvasAlpha(new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          uTop: { value: new Color(dusk.top) },
          uBottom: { value: new Color(dusk.bottom) },
          uAlphaTop: { value: dusk.alphaTop },
          uAlphaBottom: { value: dusk.alphaBottom },
          uFrost: { value: dusk.frost ?? 0 },
        },
        transparent: true,
        depthWrite: false,
        side: 2,
      }), false),
    [dusk],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  return <mesh geometry={geometry} material={material} renderOrder={1} />;
}
