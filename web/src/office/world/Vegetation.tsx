// Procedural bushes and shoreline rocks, drawn as instanced meshes (trees are real models, see Trees.tsx).
// Each species has a few seeded variants so repeats are hard to spot.

import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DodecahedronGeometry,
  Euler,
  IcosahedronGeometry,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { nearLot } from "./city";
import { nearHelipad } from "./helipadSite";
import { buildChunks } from "./cull/chunks";
import { type CullModelBuild, CullModelView } from "./cull/CullModelView";
import { type LodBands, NEAR_ZONE } from "./cull/lodSelect";
import type { LodPart } from "./cull/registry";
import { createNoise2D, mulberry32, smoothstep } from "./noise";
import { forestAmount, groundHeight, ISLAND_RADIUS, nearestRoad, PLAZA_RADIUS, ROAD_WIDTH } from "./island";

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Geometry helpers

/** Strip uv/normals and weld vertices so the shape shades smoothly and can be jittered. */
function weld(g: BufferGeometry): BufferGeometry {
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  const m = mergeVertices(g);
  m.computeVertexNormals();
  return m;
}

function paint(g: BufferGeometry, color: Color, shade: (y: number) => number = () => 1): BufferGeometry {
  const pos = g.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = shade(pos.getY(i));
    arr[i * 3] = color.r * k;
    arr[i * 3 + 1] = color.g * k;
    arr[i * 3 + 2] = color.b * k;
  }
  g.setAttribute("color", new BufferAttribute(arr, 3));
  return g;
}

function blob(radius: number, seed: number, amount: number, detail: number): BufferGeometry {
  const noise = createNoise2D(seed);
  const g = weld(new IcosahedronGeometry(radius, detail));
  const pos = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + amount * noise((v.x + v.y * 0.7) / radius * 1.3, (v.z - v.y * 0.4) / radius * 1.3);
    v.multiplyScalar(k);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const LEAVES = ["#4c7a2c", "#5d8a32", "#6b9437", "#3f6d2a"].map((c) => new Color(c));
const ROCK = new Color("#8b867c");

/** A bush: four noisy blobs. `detail` is the icosahedron subdivision (2 for LOD0, less for LODs). */
function bush(seed: number, detail = 2): BufferGeometry {
  const r = mulberry32(seed);
  const leaf = LEAVES[Math.floor(r() * LEAVES.length)];
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const g = blob(0.6 + r() * 0.5, seed * 7 + i, 0.25, detail);
    const a = r() * TAU;
    g.translate(Math.cos(a) * 0.6, 0.45 + r() * 0.3, Math.sin(a) * 0.6);
    paint(g, leaf, (y) => 0.6 + 0.4 * smoothstep(0, 1.4, y));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

function rock(seed: number, detail = 1): BufferGeometry {
  const noise = createNoise2D(seed);
  const g = weld(new DodecahedronGeometry(1, detail));
  const pos = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(1 + 0.3 * noise(v.x * 1.5 + v.y, v.z * 1.5 - v.y));
    pos.setXYZ(i, v.x * 1.4, v.y * 0.7 + 0.15, v.z * 1.1);
  }
  g.computeVertexNormals();
  return paint(g, ROCK, (y) => 0.7 + 0.3 * smoothstep(-0.5, 0.8, y));
}

// ---------------------------------------------------------------------------
// Placement

type Instance = { x: number; y: number; z: number; ry: number; s: number; tint: number; hue: number };
type Species = "bush" | "rock";
const VARIANTS: Record<Species, number> = { bush: 3, rock: 3 };

function placeVegetation(): Record<Species, Instance[][]> {
  const out = Object.fromEntries(
    (Object.keys(VARIANTS) as Species[]).map((k) => [k, Array.from({ length: VARIANTS[k] }, () => [] as Instance[])]),
  ) as Record<Species, Instance[][]>;
  const r = mulberry32(99);
  const add = (sp: Species, x: number, z: number, scale: number, sink = 0.15) => {
    out[sp][Math.floor(r() * VARIANTS[sp])].push({
      x,
      y: groundHeight(x, z) - sink,
      z,
      ry: r() * TAU,
      s: scale * (0.8 + r() * 0.45),
      tint: 0.85 + r() * 0.25,
      hue: (r() - 0.5) * 0.12,
    });
  };

  const extent = ISLAND_RADIUS * 1.25;
  for (let i = 0; i < 16000; i++) {
    const x = (r() * 2 - 1) * extent;
    const z = (r() * 2 - 1) * extent;
    const h = groundHeight(x, z);
    const road = nearestRoad(x, z).d;
    const centre = Math.hypot(x, z);
    const p = r();

    if (h > -1.2 && h < 0.8) {
      if (p < 0.012) add("rock", x, z, 0.8 + r() * 1.6, 0.3);
      continue;
    }
    if (h < 2.4 || road < ROAD_WIDTH / 2 + 4 || centre < PLAZA_RADIUS + 10 || nearLot(x, z, 1.5)) continue;

    // Undergrowth: thicker in the woods and along the road verges.
    const forest = forestAmount(x, z);
    const density = 0.02 + smoothstep(0.0, 0.4, forest) * 0.08 + (road < ROAD_WIDTH / 2 + 10 ? 0.08 : 0);
    if (p < density) add("bush", x, z, 0.9 + r() * 0.5, 0.1);
  }
  // Clear of the helipad and its path, after the draw (the rest keep their seeded places).
  for (const sp of Object.keys(out) as Species[]) out[sp] = out[sp].map((list) => list.filter((it) => !nearHelipad(it.x, it.z, 1)));
  return out;
}

// ---------------------------------------------------------------------------
// Rendering
//
// Bushes and rocks are small and many, so they are culled in 16 m chunks (one Cull_Unit each).
// Their lower levels are the same procedural shapes at lower subdivision: the same seeds and noise
// field, so the silhouette and colours match, at a quarter (LOD1) and a sixteenth (LOD2, bushes)
// of the triangles. That is cheaper than an impostor and follows the materials automatically.

const BANDS: LodBands = { near: NEAR_ZONE, far: 90, band: 2, hysteresis: 1 };

function vegetationBuild(key: string, levels: BufferGeometry[], material: Material, items: Instance[]): CullModelBuild {
  return () => {
    const geometry = levels[0];
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const bs = geometry.boundingSphere!;
    const matrices = new Float32Array(items.length * 16);
    const colors = new Float32Array(items.length * 3);
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    const p = new Vector3();
    const s = new Vector3();
    const c = new Vector3();
    const spheres = items.map((it, i) => {
      m.compose(p.set(it.x, it.y, it.z), q.setFromEuler(e.set(0, it.ry, 0)), s.setScalar(it.s));
      m.toArray(matrices, i * 16);
      colors.set([it.tint * (1 + it.hue), it.tint, it.tint * (1 - it.hue)], i * 3);
      c.copy(bs.center).applyMatrix4(m);
      return { x: c.x, y: c.y, z: c.z, r: bs.radius * it.s };
    });
    const part = (g: BufferGeometry): LodPart[] => [{ geometry: g, material }];
    return {
      spec: {
        name: key,
        levels: [part(levels[0]), part(levels[1]), levels[2] ? part(levels[2]) : []],
        bands: BANDS,
        units: buildChunks(spheres),
        matrices,
        colors,
        castShadow: true,
      },
    };
  };
}

/** Foliage material with a gentle wind sway that grows with height above the ground. */
function foliageMaterial(time: { value: number }): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = "uniform float uTime;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float phase = instanceMatrix[3][0] * 0.11 + instanceMatrix[3][2] * 0.07;
        float sway = max(position.y - 2.0, 0.0) * 0.02;
        transformed.x += sin(uTime * 1.3 + phase) * sway;
        transformed.z += cos(uTime * 1.1 + phase) * sway * 0.6;
      #endif`,
    );
  };
  return mat;
}

export function Vegetation() {
  const time = useMemo(() => ({ value: 0 }), []);
  const groups = useMemo(() => {
    const placed = placeVegetation();
    const foliage = foliageMaterial(time);
    const stone = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    const build: Record<Species, { make: (seed: number) => BufferGeometry[]; material: Material }> = {
      bush: { make: (seed) => [bush(seed, 2), bush(seed, 1), bush(seed, 0)], material: foliage },
      rock: { make: (seed) => [rock(seed, 1), rock(seed, 0)], material: stone },
    };
    return (Object.keys(placed) as Species[]).flatMap((sp) =>
      placed[sp].flatMap((items, v) => {
        if (items.length === 0) return [];
        const key = `${sp}-${v}`;
        const levels = build[sp].make(1000 + v * 37 + sp.length);
        return [{ key, build: vegetationBuild(key, levels, build[sp].material, items) }];
      }),
    );
  }, [time]);

  useFrame((_, dt) => {
    time.value += dt;
  });

  return (
    <group>
      {groups.map((g) => (
        <CullModelView key={g.key} build={g.build} />
      ))}
    </group>
  );
}
