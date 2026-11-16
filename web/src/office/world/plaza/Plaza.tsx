// The HQ plaza's own meshes, beside the solid parts merged into the HQ (buildPlaza.ts):
//  - the paths, paved in two tones over the plaza disc: a darker main path from the front avenue
//    to the door, a lighter ring path, spurs to the side doors, the loading dock and the other
//    avenues, each edged with a dark granite band. The pieces never overlap one another, and a
//    polygon offset keeps them above the disc (Roads.tsx) without z-fighting;
//  - the self-lit parts (lamp diffusers, bollard bands, uplights, signs), warm amber in the
//    Halloween theme;
//  - the fountain's water, with a cheap animated ripple in its normals.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, MeshBasicMaterial, MeshStandardMaterial } from "three";
import { themeStore } from "../../interior/themeStore";
import { HQ_PLAZA, LOTS } from "../city";
import { PLAZA_HEIGHT } from "../island";
import { SKY_ENV } from "../skyEnv";
import { pavingTexture } from "../textures";
import type { PlazaMeshes } from "./buildPlaza";
import { AVENUE_HALF, MAIN_PATH_HALF, RING_PATH } from "./layout";

const BAND = 0.4;
const TONE = {
  main: [0.74, 0.72, 0.69],
  ring: [0.95, 0.89, 0.79],
  band: [0.45, 0.45, 0.47],
} as const;

type Quad = { p: [number, number][]; uv: [number, number][]; tone: readonly number[] };

/** Quads in the HQ frame into one flat geometry facing up. */
function pavingGeometry(quads: Quad[]): BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (const q of quads) {
    const base = pos.length / 3;
    q.p.forEach(([x, z], i) => {
      pos.push(x, 0, z);
      nrm.push(0, 1, 0);
      uv.push(...q.uv[i]);
      col.push(...q.tone);
    });
    // Wind each triangle to face up (+y): counter-clockwise seen from above in (x, -z).
    const [a, b, c] = [q.p[0], q.p[1], q.p[2]];
    const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) >= 0;
    if (up) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nrm, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** A straight strip from `s0` to `s1` along unit (ux, uz), between offsets `a` and `b` across it. */
function strip(ux: number, uz: number, s0: number, s1: number, a0: number, b0: number, a1: number, b1: number, tone: readonly number[]): Quad {
  // Across: (uz, -ux) is to the right of the direction of travel.
  const at = (s: number, o: number): [number, number] => [ux * s + uz * o, uz * s - ux * o];
  const p = [at(s0, a0), at(s0, b0), at(s1, b1), at(s1, a1)];
  return { p, uv: p.map(([x, z]) => [x / 6, z / 6]), tone };
}

/** An annular strip from r0 to r1, angles from `start(r)` to `end(r)` (radians). */
function arc(r0: number, r1: number, start: (r: number) => number, end: (r: number) => number, tone: readonly number[]): Quad[] {
  const out: Quad[] = [];
  const n = Math.ceil(((end(r1) - start(r1)) * r1) / 1.5);
  const ang = (r: number, t: number) => start(r) + (end(r) - start(r)) * t;
  for (let k = 0; k < n; k++) {
    const t0 = k / n;
    const t1 = (k + 1) / n;
    const pt = (r: number, t: number): [number, number] => [Math.cos(ang(r, t)) * r, Math.sin(ang(r, t)) * r];
    const p = [pt(r0, t0), pt(r1, t0), pt(r1, t1), pt(r0, t1)];
    // Slabs follow the ring: u along it, v across it.
    const uv = ([r, t]: [number, number]): [number, number] => [(ang(r, t) * (RING_PATH.r0 + RING_PATH.r1)) / 2 / 6, (r - RING_PATH.r0) / 6];
    out.push({ p, uv: [uv([r0, t0]), uv([r1, t0]), uv([r1, t1]), uv([r0, t1])], tone });
  }
  return out;
}

/** The plaza's paths, in the HQ frame. */
function pathQuads(): Quad[] {
  const hq = LOTS[0];
  const z0 = hq.d / 2 + hq.front - 0.4; // under the front kerb of the raised entrance plaza
  const flare = 44;
  const end = 49.5;
  const W = MAIN_PATH_HALF;
  const quads: Quad[] = [];
  // Main path: straight to the ring and beyond, then flaring out to the avenue's sidewalks.
  quads.push(strip(0, 1, z0, flare, -(W - BAND), W - BAND, -(W - BAND), W - BAND, TONE.main));
  quads.push(strip(0, 1, flare, end, -(W - BAND), W - BAND, -(AVENUE_HALF - BAND), AVENUE_HALF - BAND, TONE.main));
  for (const s of [-1, 1]) {
    quads.push(strip(0, 1, z0, flare, s * (W - BAND), s * W, s * (W - BAND), s * W, TONE.band));
    quads.push(strip(0, 1, flare, end, s * (W - BAND), s * W, s * (AVENUE_HALF - BAND), s * AVENUE_HALF, TONE.band));
  }
  // Ring path, open where the main path crosses it, with a band on each edge.
  const gap = (r: number) => Math.asin(W / r);
  const start = (r: number) => Math.PI / 2 + gap(r);
  const stop = (r: number) => Math.PI / 2 + Math.PI * 2 - gap(r);
  const { r0, r1 } = RING_PATH;
  quads.push(...arc(r0 + BAND, r1 - BAND, start, stop, TONE.ring));
  quads.push(...arc(r0, r0 + BAND, start, stop, TONE.band));
  quads.push(...arc(r1 - BAND, r1, start, stop, TONE.band));
  // Spurs: the side doors and the loading dock (forecourt to ring), the other avenues (forecourt
  // to the rim, broken by the ring).
  const S = 2.5;
  const spur = (ux: number, uz: number, s0: number, s1: number, w0 = S, w1 = S) => {
    quads.push(strip(ux, uz, s0, s1, -(w0 - BAND), w0 - BAND, -(w1 - BAND), w1 - BAND, TONE.ring));
    for (const s of [-1, 1]) quads.push(strip(ux, uz, s0, s1, s * (w0 - BAND), s * w0, s * (w1 - BAND), s * w1, TONE.band));
  };
  // Each spur stops where its corners meet the ring, so the two never overlap.
  const side = hq.w / 2 + 4.5;
  const toRing = Math.sqrt(r0 * r0 - S * S);
  spur(1, 0, side, toRing);
  spur(-1, 0, side, toRing);
  // The dock spur runs straight back from the dock door, off the centre line.
  const dockX = -hq.w / 5;
  const dockEnd = Math.sqrt(r0 * r0 - (Math.abs(dockX) + S) ** 2);
  quads.push(shift(strip(0, -1, side, dockEnd, -(S - BAND), S - BAND, -(S - BAND), S - BAND, TONE.ring), dockX));
  for (const s of [-1, 1]) quads.push(shift(strip(0, -1, side, dockEnd, s * (S - BAND), s * S, s * (S - BAND), s * S, TONE.band), dockX));
  for (const [ux, uz] of HQ_PLAZA.avenues.slice(1)) {
    spur(ux, uz, 24, toRing);
    spur(ux, uz, r1, flare, S + 0.6, S + 0.6);
    spur(ux, uz, flare, end, S + 0.6, AVENUE_HALF);
  }
  return quads;
}

const shift = (q: Quad, dx: number): Quad => ({ ...q, p: q.p.map(([x, z]) => [x + dx, z] as [number, number]), uv: q.p.map(([x, z]) => [(x + dx) / 6, z / 6] as [number, number]) });

function PlazaPaving() {
  const { geometry, material } = useMemo(() => {
    const map = pavingTexture();
    // Polygon offset between the disc (-2) and the driveways (-2.5): above the disc, never above a road.
    const material = new MeshStandardMaterial({ map, vertexColors: true, roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -2.3, polygonOffsetUnits: -2.3 });
    return { geometry: pavingGeometry(pathQuads()), material };
  }, []);
  const hq = LOTS[0];
  return <mesh geometry={geometry} material={material} position={[hq.x, PLAZA_HEIGHT + 0.165, hq.z]} rotation={[0, hq.ry, 0]} receiveShadow />;
}

/** Amber in the Halloween theme, as lit by candles; neutral otherwise. */
const GLOW = { default: new Color(1, 1, 1), halloween: new Color(1.3, 0.62, 0.26) };

function waterMaterial(time: { value: number }): MeshStandardMaterial {
  // Translucent, so the basin floor shows through the pool and the bowls through the curtains.
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.1, envMap: SKY_ENV.texture, envMapIntensity: 1.25, side: DoubleSide, transparent: true, opacity: 0.78 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader.replace("void main() {", "varying vec3 vWaterPos;\nvoid main() {\n  vWaterPos = position;");
    shader.fragmentShader = shader.fragmentShader.replace("void main() {", "uniform float uTime;\nvarying vec3 vWaterPos;\nvoid main() {").replace(
      "#include <normal_fragment_begin>",
      `#include <normal_fragment_begin>
      // Rings on the pools, and water running down the sheets (the geometry is in world space).
      vec3 w = vWaterPos;
      float fall = w.y * 14.0 + uTime * 9.0;
      vec3 rip = vec3(
        sin(w.x * 9.0 + uTime * 2.3) + sin(w.z * 7.0 - uTime * 1.9 + w.x * 3.0) + sin(fall + w.x * 5.0) * 0.6,
        0.0,
        cos(w.z * 8.0 + uTime * 2.1) + cos(w.x * 6.0 - uTime * 2.7) + cos(fall + w.z * 5.0) * 0.6) * 0.05;
      normal = normalize(normal + (viewMatrix * vec4(rip, 0.0)).xyz);`,
    );
  };
  mat.customProgramCacheKey = () => "polly-plaza-water-1";
  return mat;
}

export function Plaza({ meshes }: { meshes: PlazaMeshes }) {
  const time = useMemo(() => ({ value: 0 }), []);
  const { glow, water } = useMemo(() => ({ glow: new MeshBasicMaterial({ vertexColors: true }), water: waterMaterial(time) }), [time]);
  useEffect(() => {
    const apply = () => glow.color.copy(GLOW[themeStore.get()]);
    apply();
    return themeStore.subscribe(apply);
  }, [glow]);
  useFrame((_, dt) => {
    time.value += dt;
  });
  return (
    <group>
      <PlazaPaving />
      {meshes.glow && <mesh geometry={meshes.glow} material={glow} />}
      {meshes.water && <mesh geometry={meshes.water} material={water} receiveShadow />}
    </group>
  );
}
