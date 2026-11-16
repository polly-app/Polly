// The plants in every planter and bed (towers' hedge and tree planters, the HQ plaza's beds and
// pots), drawn as instanced foliage through the CullSystem: one model per kind of plant, culled in
// 16 m chunks, LOD0 near the camera and a lighter LOD1 beyond, like the bushes in Vegetation.tsx.
//
// Each kind is a procedural unit plant about a metre across, scaled per instance, at three levels
// of detail:
//  - hedge: a clipped box hedge segment, its faces lumpy and studded with sprigs;
//  - shrub: a mound of leaf clumps (also the box balls in the pots);
//  - bloom: a low leafy clump with flower heads, the heads tinted by the instance colour;
//  - grass: an ornamental grass, thin arching blades.
// The leaf material breaks the surfaces up with world-space noise in colour and normal, so a
// clump reads as many small leaves rather than a smooth blob. Small plants (blooms, grasses) cast
// no shadow. In the Halloween theme the flowers turn orange and purple and some shrubs go russet.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  FrontSide,
  IcosahedronGeometry,
  type Material,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { themeStore } from "../../interior/themeStore";
import { buildChunks } from "../cull/chunks";
import { type CullModelBuild, CullModelView } from "../cull/CullModelView";
import type { LodBands } from "../cull/lodSelect";
import { createNoise2D, mulberry32, smoothstep } from "../noise";
import type { PlantInstance, PlantKind } from "../towerKit";

const TAU = Math.PI * 2;
/**
 * Full detail only close by: planters are many and small, and LOD1 keeps the leaf shading. LOD2
 * (a plain mound or block) is for the far city's planters and roof gardens.
 */
const BANDS: LodBands = { near: 14, far: 70, band: 2, hysteresis: 1 };

// ---------------------------------------------------------------------------
// Geometry

/** Strip uv and normals and weld, so a shape can be displaced and shade smoothly. */
function weld(g: BufferGeometry): BufferGeometry {
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  return mergeVertices(g);
}

function paint(g: BufferGeometry, color: Color, shade: (p: Vector3) => number, petal = 0): BufferGeometry {
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const p = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    const k = shade(p.fromBufferAttribute(pos, i));
    colors.set([color.r * k, color.g * k, color.b * k], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(colors, 3));
  g.setAttribute("aPetal", new BufferAttribute(new Float32Array(pos.count).fill(petal), 1));
  return g;
}

function lumpy(radius: number, seed: number, amount: number, detail: number): BufferGeometry {
  const noise = createNoise2D(seed);
  const g = weld(new IcosahedronGeometry(radius, detail));
  const pos = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(1 + amount * noise((v.x + v.y * 0.7) / radius * 1.4, (v.z - v.y * 0.4) / radius * 1.4));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const LEAF = new Color("#3f6f2c");
const LEAF_LIGHT = new Color("#5b8a35");
const HEDGE = new Color("#355f27");
const STEM = new Color("#4d7a30");

/**
 * Small leaf sprigs scattered over a surface, mostly sunk into it: they break up the silhouette
 * and the light without reading as separate shapes. `at` gives a point and its outward normal.
 */
function sprigs(n: number, seed: number, at: (r: () => number) => [Vector3, Vector3], size: [number, number], base: Color): BufferGeometry[] {
  const r = mulberry32(seed);
  const out: BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const [p, nrm] = at(r);
    const s = size[0] + r() * (size[1] - size[0]);
    const g = weld(new IcosahedronGeometry(s, 0));
    g.rotateY(r() * TAU);
    g.rotateX(r() * TAU);
    g.translate(p.x + nrm.x * s * 0.1, p.y + nrm.y * s * 0.1, p.z + nrm.z * s * 0.1);
    g.computeVertexNormals();
    const tone = 0.8 + r() * 0.25;
    out.push(paint(g, base.clone().lerp(LEAF_LIGHT, r() * 0.3), (q) => tone * (0.62 + 0.38 * smoothstep(0, 1, q.y))));
  }
  return out;
}

/** Clipped hedge segment: a rounded box, x and z from -0.5 to 0.5, y from 0 to 1. */
function hedgeGeometry(lod: 0 | 1 | 2): BufferGeometry {
  const seg = lod === 0 ? 4 : lod === 1 ? 2 : 1;
  const g = weld(new BoxGeometry(1, 1, 1, seg, seg, seg));
  const noise = createNoise2D(71);
  const pos = g.attributes.position;
  const v = new Vector3();
  const inner = new Vector3();
  const R = 0.13;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    inner.set(Math.max(-0.5 + R, Math.min(0.5 - R, v.x)), Math.max(-0.5 + R, Math.min(0.5 - R, v.y)), Math.max(-0.5 + R, Math.min(0.5 - R, v.z)));
    const d = v.clone().sub(inner);
    const len = d.length() || 1;
    d.divideScalar(len);
    const bump = lod === 0 ? noise(v.x * 4 + v.y * 3, v.z * 4 - v.y * 3) * 0.03 : 0;
    v.copy(inner).addScaledVector(d, R + bump);
    pos.setXYZ(i, v.x, v.y + 0.5, v.z);
  }
  g.computeVertexNormals();
  paint(g, HEDGE, (p) => 0.55 + 0.45 * smoothstep(0, 1, p.y));
  const n = lod === 0 ? 30 : lod === 1 ? 4 : 0;
  if (n === 0) return g;
  const parts = sprigs(
    n,
    90 + lod,
    (r) => {
      // On the top or one of the four sides, never the hidden underside.
      const face = Math.floor(r() * 6);
      const a = r() - 0.5;
      const b = r() - 0.5;
      if (face < 2) return [new Vector3(a * 0.9, 1.0, b * 0.9), new Vector3(0, 1, 0)];
      const side = face - 2;
      const sx = side === 0 ? 0.5 : side === 1 ? -0.5 : a * 0.92;
      const sz = side === 2 ? 0.5 : side === 3 ? -0.5 : a * 0.92;
      const nrm = new Vector3(side === 0 ? 1 : side === 1 ? -1 : 0, 0, side === 2 ? 1 : side === 3 ? -1 : 0);
      return [new Vector3(sx, 0.15 + (b + 0.5) * 0.82, sz), nrm];
    },
    lod === 0 ? [0.06, 0.1] : [0.09, 0.12],
    HEDGE,
  );
  return mergeGeometries([g, ...parts]);
}

/** Fits a geometry into x, z in [-0.5, 0.5] around its centre and y from 0 to 1. */
function unit(g: BufferGeometry): BufferGeometry {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const w = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
  g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  g.scale(1 / w, 1 / (b.max.y - b.min.y), 1 / w);
  g.computeVertexNormals();
  return g;
}

/** Rounded shrub: a mound of leaf clumps. */
function shrubGeometry(lod: 0 | 1 | 2): BufferGeometry {
  if (lod === 2) {
    // Far away: one lumpy mound.
    const g = lumpy(0.5, 41, 0.18, 0);
    g.scale(1, 0.85, 1);
    return unit(paint(g, LEAF, (p) => 0.55 + 0.45 * smoothstep(-0.3, 0.4, p.y)));
  }
  const r = mulberry32(31);
  const parts: BufferGeometry[] = [];
  const clumps: Vector3[] = [new Vector3(0, 0.55, 0)];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + r() * 0.5;
    clumps.push(new Vector3(Math.cos(a) * 0.3, 0.3 + r() * 0.12, Math.sin(a) * 0.3));
  }
  clumps.forEach((c, i) => {
    const rad = i === 0 ? 0.38 : 0.3 + r() * 0.06;
    const g = lumpy(rad, 40 + i, 0.22, lod === 0 ? 1 : 0);
    g.translate(c.x, c.y, c.z);
    const leaf = LEAF.clone().lerp(LEAF_LIGHT, r() * 0.5);
    parts.push(paint(g, leaf, (p) => 0.5 + 0.5 * smoothstep(0.05, 0.85, p.y)));
  });
  if (lod === 0)
    parts.push(
      ...sprigs(
        16,
        77,
        (rr) => {
          const c = clumps[Math.floor(rr() * clumps.length)];
          const dir = new Vector3(rr() - 0.5, rr() * 0.8, rr() - 0.5).normalize();
          return [c.clone().addScaledVector(dir, 0.3), dir];
        },
        [0.06, 0.1],
        LEAF,
      ),
    );
  return unit(mergeGeometries(parts));
}

/** Perennial: a low leafy clump with flower heads (aPetal = 1 on the petals). */
function bloomGeometry(lod: 0 | 1 | 2): BufferGeometry {
  const r = mulberry32(53);
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < (lod === 2 ? 1 : 2); i++) {
    const g = lumpy(0.19, 60 + i, 0.25, lod === 0 ? 1 : 0);
    g.scale(1, 0.6, 1);
    g.translate((i - 0.5) * 0.14, 0.1, (i - 0.5) * 0.05);
    parts.push(paint(g, STEM, (p) => 0.55 + 0.45 * smoothstep(0, 0.25, p.y)));
  }
  // Flower heads: small open cups facing up, a darker eye in the middle.
  const heads = lod === 0 ? 9 : lod === 1 ? 5 : 3;
  for (let i = 0; i < heads; i++) {
    const a = r() * TAU;
    const d = Math.sqrt(r()) * 0.2;
    const y = 0.22 + r() * 0.14;
    const n = lod === 0 ? 6 : 4;
    const head = new BufferGeometry();
    const pos: number[] = [0, -0.012, 0];
    for (let k = 0; k <= n; k++) pos.push(Math.cos((k / n) * TAU) * 0.075, 0.012, Math.sin((k / n) * TAU) * 0.075);
    head.setAttribute("position", new Float32BufferAttribute(pos, 3));
    head.setIndex(Array.from({ length: n }, (_, k) => [0, k + 2, k + 1]).flat());
    head.rotateX((r() - 0.5) * 0.6);
    head.rotateZ((r() - 0.5) * 0.6);
    head.translate(Math.cos(a) * d, y, Math.sin(a) * d);
    head.computeVertexNormals();
    // The eye: the centre vertex darker (vertex colours shade the cup toward it).
    paint(head, new Color(1, 1, 1), () => 0.95, 1);
    const col = head.getAttribute("color") as BufferAttribute;
    col.setXYZ(0, 0.55, 0.42, 0.12);
    const petal = head.getAttribute("aPetal") as BufferAttribute;
    petal.setX(0, 0.15);
    parts.push(head);
  }
  return mergeGeometries(parts);
}

/** Ornamental grass: arching tapered blades from one base. */
function grassGeometry(lod: 0 | 1 | 2): BufferGeometry {
  const r = mulberry32(97);
  const n = lod === 0 ? 18 : lod === 1 ? 8 : 5;
  const segs = lod === 0 ? 3 : lod === 1 ? 2 : 1;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const base = new Color("#4f7a2f");
  const tip = new Color("#b7b06a");
  for (let b = 0; b < n; b++) {
    const a = r() * TAU;
    const lean = 0.25 + r() * 0.45;
    const h = 0.55 + r() * 0.3;
    const w = 0.03 + r() * 0.015;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const first = positions.length / 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const out = lean * h * t * t;
      const y = h * (t - 0.25 * lean * t * t);
      const half = w * (1 - t * 0.9);
      // Across the blade: perpendicular to its lean.
      const cx = dx * out;
      const cz = dz * out;
      positions.push(cx - dz * half, y, cz + dx * half, cx + dz * half, y, cz - dx * half);
      const c = base.clone().lerp(tip, t * t);
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
      if (s < segs) {
        const i = first + s * 2;
        index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.setAttribute("aPetal", new Float32BufferAttribute(new Float32Array(positions.length / 3), 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// Material

const NOISE_GLSL = /* glsl */ `
float plantHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float plantNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(plantHash(i + vec3(0, 0, 0)), plantHash(i + vec3(1, 0, 0)), f.x),
                 mix(plantHash(i + vec3(0, 1, 0)), plantHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(plantHash(i + vec3(0, 0, 1)), plantHash(i + vec3(1, 0, 1)), f.x),
                 mix(plantHash(i + vec3(0, 1, 1)), plantHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

type Look = { leafScale: number; bump: number; sway: number; autumn: number };
const LOOKS: Record<PlantKind, Look> = {
  hedge: { leafScale: 9, bump: 0.75, sway: 0.004, autumn: 0.15 },
  shrub: { leafScale: 8, bump: 0.7, sway: 0.01, autumn: 0.55 },
  bloom: { leafScale: 14, bump: 0.5, sway: 0.03, autumn: 0 },
  grass: { leafScale: 0, bump: 0, sway: 0.09, autumn: 0.8 },
};

function plantMaterial(kind: PlantKind, time: { value: number }, theme: { value: number }): MeshStandardMaterial {
  const look = LOOKS[kind];
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: kind === "bloom" ? 0.7 : 0.85, side: kind === "grass" ? DoubleSide : FrontSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uTheme = theme;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform float uTheme;
        attribute float aPetal;
        varying vec3 vPlantPos;
        varying float vPetal;
        ${NOISE_GLSL}`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        vPetal = aPetal;
        #ifdef USE_INSTANCING_COLOR
          // Undo the instance colour on leaves; petals keep it (and turn orange or purple at Halloween).
          vec3 ic = max(instanceColor.xyz, vec3(1e-3));
          vColor.xyz /= ic;
          vec3 spooky = ic.r >= ic.b ? vec3(1.0, 0.36, 0.04) : vec3(0.42, 0.1, 0.8);
          vec3 petal = mix(ic, spooky * (0.75 + 0.35 * plantHash(instanceMatrix[3].xyz)), uTheme);
          vColor.xyz *= mix(${kind === "bloom" ? "vec3(1.0)" : "ic"}, petal, aPetal);
        #endif
        #ifdef USE_INSTANCING
          // Some shrubs turn russet in autumn (the Halloween theme).
          float fall = step(1.0 - ${look.autumn.toFixed(2)}, plantHash(instanceMatrix[3].xyz * 1.7)) * uTheme * (1.0 - aPetal);
          vColor.xyz *= mix(vec3(1.0), vec3(1.75, 0.55, 0.26), fall);
        #endif`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vPlantPos = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
          float phase = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.23;
          float sway = position.y * position.y * ${look.sway.toFixed(3)};
          transformed.x += sin(uTime * 1.7 + phase + position.y * 2.0) * sway;
          transformed.z += cos(uTime * 1.3 + phase) * sway * 0.7;
        #else
          vPlantPos = (modelMatrix * vec4(position, 1.0)).xyz;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vPlantPos;
        varying float vPetal;
        ${NOISE_GLSL}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        ${
          look.leafScale > 0
            ? `float leaves = plantNoise(vPlantPos * ${look.leafScale.toFixed(1)}) * 0.6 + plantNoise(vPlantPos * ${(look.leafScale * 2.7).toFixed(1)}) * 0.4;
        diffuseColor.rgb *= mix(0.6 + 0.65 * leaves, 1.0, vPetal);`
            : ""
        }`,
      )
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
        ${
          look.bump > 0
            ? `vec3 lp = vPlantPos * ${(look.leafScale * 1.3).toFixed(1)};
        vec3 jitter = vec3(plantNoise(lp), plantNoise(lp + 17.3), plantNoise(lp + 31.7)) - 0.5;
        normal = normalize(normal + jitter * ${look.bump.toFixed(2)} * (1.0 - vPetal));`
            : ""
        }`,
      );
  };
  mat.customProgramCacheKey = () => `polly-plant-${kind}-1`;
  return mat;
}

// ---------------------------------------------------------------------------
// Rendering

const GEOMETRY: Record<PlantKind, (lod: 0 | 1 | 2) => BufferGeometry> = { hedge: hedgeGeometry, shrub: shrubGeometry, bloom: bloomGeometry, grass: grassGeometry };
const KINDS: PlantKind[] = ["hedge", "shrub", "bloom", "grass"];
const CASTS: Record<PlantKind, boolean> = { hedge: true, shrub: true, bloom: false, grass: false };

function plantBuild(kind: PlantKind, items: PlantInstance[], material: Material): CullModelBuild {
  return () => {
    const lod0 = GEOMETRY[kind](0);
    const lod1 = GEOMETRY[kind](1);
    const lod2 = GEOMETRY[kind](2);
    lod0.computeBoundingSphere();
    const bs = lod0.boundingSphere!;
    const matrices = new Float32Array(items.length * 16);
    const colors = new Float32Array(items.length * 3);
    const c = new Vector3();
    const s = new Vector3();
    const spheres = items.map((it, i) => {
      it.matrix.toArray(matrices, i * 16);
      colors.set(it.tint, i * 3);
      c.copy(bs.center).applyMatrix4(it.matrix);
      s.setFromMatrixScale(it.matrix);
      return { x: c.x, y: c.y, z: c.z, r: bs.radius * Math.max(s.x, s.y, s.z) };
    });
    return {
      spec: {
        name: `plant-${kind}`,
        levels: [[{ geometry: lod0, material }], [{ geometry: lod1, material }], [{ geometry: lod2, material }]],
        bands: BANDS,
        units: buildChunks(spheres),
        matrices,
        colors,
        castShadow: CASTS[kind],
        // Low and static: the static shadow map is enough, no per-frame cascade pass.
        cascadeShadow: false,
      },
      dispose: () => {
        lod0.dispose();
        lod1.dispose();
        lod2.dispose();
      },
    };
  };
}

export function Planting({ plants }: { plants: PlantInstance[] }) {
  const time = useMemo(() => ({ value: 0 }), []);
  const theme = useMemo(() => ({ value: themeStore.get() === "halloween" ? 1 : 0 }), []);
  useEffect(() => themeStore.subscribe(() => void (theme.value = themeStore.get() === "halloween" ? 1 : 0)), [theme]);
  const builds = useMemo(
    () =>
      KINDS.flatMap((kind) => {
        const items = plants.filter((p) => p.kind === kind);
        return items.length ? [{ kind, build: plantBuild(kind, items, plantMaterial(kind, time, theme)) }] : [];
      }),
    [plants, time, theme],
  );
  useFrame((_, dt) => {
    time.value += dt;
  });
  return (
    <group>
      {builds.map((b) => (
        <CullModelView key={b.kind} build={b.build} />
      ))}
    </group>
  );
}
