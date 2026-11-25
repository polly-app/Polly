// Real tree models (converted from the downloaded FBX packs to small GLBs in public/models/trees),
// drawn as instanced meshes and placed by terrain: palms on the beach, woods inland, pines on the
// forest edges. Placement is seeded, so the island looks the same on every launch.

import { useFrame, useLoader } from "@react-three/fiber";
import { useMemo } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Euler,
  FrontSide,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  RGBADepthPacking,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { nearLot, STREET_TREES } from "./city";
import { nearHelipad } from "./helipadSite";
import { singleUnits } from "./cull/chunks";
import { type LodBands, NEAR_ZONE } from "./cull/lodSelect";
import { type CullModelBuild, CullModelView } from "./cull/CullModelView";
import type { LodPart } from "./cull/registry";
import { clusterVertices, type IndexedMesh, pruneClusters } from "./cull/simplify";
import { partsSphere } from "./impostors/bakeImpostor";
import { createImpostor } from "./impostors/impostorBaker";
import { mulberry32, smoothstep } from "./noise";
import { forestAmount, groundHeight, ISLAND_RADIUS, nearestRoad, PLAZA_RADIUS, ROAD_WIDTH } from "./island";

const BASE = `${import.meta.env.BASE_URL}models/trees/`;
const TAU = Math.PI * 2;

type Look = { map?: string; alpha?: string; color?: string; leaf?: boolean };
type Model = { file: string; radius: number; parts: Record<string, Look> };

const GLEDITSIA_BARK: Look = { map: "gleditsia_bark.jpg" };
const MODELS = {
  gleditsia_1: { file: "gleditsia_1.glb", radius: 5.5, parts: { bark: GLEDITSIA_BARK, leaf: { map: "gleditsia_leaf_b.jpg", alpha: "gleditsia_leaf_mask.jpg", leaf: true } } },
  gleditsia_5: { file: "gleditsia_5.glb", radius: 4.6, parts: { bark: GLEDITSIA_BARK, leaf: { map: "gleditsia_leaf_b.jpg", alpha: "gleditsia_leaf_mask.jpg", leaf: true } } },
  leafy: { file: "leafy.glb", radius: 6, parts: { bark: { map: "bark_03.jpg" }, leaf: { map: "mango_leaves.png", leaf: true } } },
  pine: { file: "pine.glb", radius: 5, parts: { bark: { map: "bark_03.jpg", color: "#7f8f6a" }, leaf: { color: "#355c2c", leaf: true } } },
  palm_1: { file: "palm_1.glb", radius: 3.5, parts: { trunk: { color: "#8a7354" }, crown: { color: "#6f6040" }, frond: { color: "#5f8c34", leaf: true } } },
  palm_2: { file: "palm_2.glb", radius: 4, parts: { trunk: { color: "#8a7354" }, crown: { color: "#6f6040" }, frond: { color: "#5a8631", leaf: true } } },
  palm_3: { file: "palm_3.glb", radius: 3.2, parts: { trunk: { color: "#8a7354" }, crown: { color: "#6f6040" }, frond: { color: "#638f37", leaf: true } } },
  palm_4: { file: "palm_4.glb", radius: 3.4, parts: { trunk: { color: "#8a7354" }, crown: { color: "#6f6040" }, frond: { color: "#5f8c34", leaf: true } } },
} satisfies Record<string, Model>;
type ModelId = keyof typeof MODELS;
const IDS = Object.keys(MODELS) as ModelId[];
const PALMS: ModelId[] = ["palm_1", "palm_2", "palm_3", "palm_4"];

// ---------------------------------------------------------------------------
// Placement

type Instance = { x: number; y: number; z: number; ry: number; s: number; tint: number };

function placeTrees(): Record<ModelId, Instance[]> {
  const out = Object.fromEntries(IDS.map((id) => [id, [] as Instance[]])) as Record<ModelId, Instance[]>;
  const r = mulberry32(4242);
  // Spacing grid so canopies don't sink into each other.
  const taken: { x: number; z: number; rad: number }[] = [];
  const CELL = 16;
  const grid = new Map<number, number[]>();
  const key = (ix: number, iz: number) => (ix + 200) * 400 + (iz + 200);
  const free = (x: number, z: number, rad: number) => {
    const ix = Math.floor(x / CELL);
    const iz = Math.floor(z / CELL);
    for (let a = ix - 1; a <= ix + 1; a++)
      for (let b = iz - 1; b <= iz + 1; b++)
        for (const i of grid.get(key(a, b)) ?? []) {
          const t = taken[i];
          if (Math.hypot(t.x - x, t.z - z) < (t.rad + rad) * 0.62) return false;
        }
    return true;
  };
  const add = (id: ModelId, x: number, z: number, s: number) => {
    const rad = MODELS[id].radius * s;
    if (!free(x, z, rad)) return;
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
    grid.set(k, [...(grid.get(k) ?? []), taken.length]);
    taken.push({ x, z, rad });
    out[id].push({ x, y: groundHeight(x, z) - 0.25 * s, z, ry: r() * TAU, s, tint: 0.88 + r() * 0.22 });
  };

  const extent = ISLAND_RADIUS * 1.25;
  for (let i = 0; i < 24000; i++) {
    const x = (r() * 2 - 1) * extent;
    const z = (r() * 2 - 1) * extent;
    const h = groundHeight(x, z);
    const road = nearestRoad(x, z).d;
    const p = r();
    const s = 0.9 + r() * 0.4;
    if (Math.hypot(x, z) < PLAZA_RADIUS + 12) continue;

    // Beach: scattered palms on the sand, clear of the beach roads.
    if (h > 0.9 && h < 2.5) {
      if (road > ROAD_WIDTH / 2 + 4 && p < 0.05) add(PALMS[Math.floor(r() * PALMS.length)], x, z, s * 1.3);
      continue;
    }
    if (h < 2.5) continue;

    const forest = forestAmount(x, z);
    const clearance = ROAD_WIDTH / 2 + 3;
    if (road < clearance + 3) continue;
    // Woods where the forest noise is high, a few lone trees elsewhere.
    const density = 0.025 + smoothstep(-0.05, 0.3, forest) * 0.75;
    if (p > density) continue;
    const q = r();
    let id: ModelId;
    if (forest > 0.25 && q < 0.35) id = "pine";
    // (gleditsia_3, the third of this draw, had flat triangular forks in its trunk: leafy instead.)
    else if (q < 0.6) id = (["gleditsia_1", "leafy", "gleditsia_5"] as const)[Math.floor(r() * 3)];
    else id = "leafy";
    if (road < clearance + MODELS[id].radius * s * 0.7) continue;
    if (nearLot(x, z, MODELS[id].radius * s * 0.6)) continue;
    add(id, x, z, s);
  }
  // Clear of the helipad and its path. Filtered after the draw, so the rest of the island's trees
  // keep the places the seed gives them.
  for (const id of IDS) out[id] = out[id].filter((t) => !nearHelipad(t.x, t.z, MODELS[id].radius * t.s * 0.6));
  // Street trees in the towers' planters, and the HQ plaza's trees (species and size from its layout).
  STREET_TREES.forEach((t, i) => {
    const id: ModelId = t.species ?? (["gleditsia_5", "gleditsia_1", "leafy"] as const)[i % 3];
    out[id].push({ x: t.x, y: t.y, z: t.z, ry: r() * TAU, s: t.s ?? (id === "leafy" ? 0.52 : 0.62), tint: 0.95 + r() * 0.1 });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Materials

function prep(tex: Texture, color: boolean): Texture {
  tex.flipY = false; // glTF UV convention
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.anisotropy = 8;
  if (color) tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Gentle wind sway for foliage, growing with height above the trunk base. */
function addSway(mat: MeshStandardMaterial, time: { value: number }) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = "uniform float uTime;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float phase = instanceMatrix[3][0] * 0.11 + instanceMatrix[3][2] * 0.07;
        float sway = max(position.y - 2.5, 0.0) * 0.012;
        transformed.x += sin(uTime * 1.2 + phase + position.y * 0.3) * sway;
        transformed.z += cos(uTime * 0.9 + phase) * sway * 0.6;
      #endif`,
    );
  };
}

function makeMaterials(look: Look, textures: Record<string, Texture>, time: { value: number }) {
  const map = look.map ? textures[look.map] : null;
  const alphaMap = look.alpha ? textures[look.alpha] : null;
  const cutout = !!alphaMap || look.map?.endsWith(".png");
  const material = new MeshStandardMaterial({
    map,
    alphaMap,
    color: look.color ?? "#ffffff",
    roughness: look.leaf ? 0.8 : 0.95,
    alphaTest: cutout ? 0.45 : 0,
    side: look.leaf ? DoubleSide : FrontSide,
  });
  if (look.leaf) addSway(material, time);
  // Cut-out leaves need a matching depth material, or their shadows are solid squares.
  const depth = cutout ? new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map, alphaMap, alphaTest: 0.45 }) : undefined;
  return { material, depth };
}

// ---------------------------------------------------------------------------
// Levels of detail
//
// LOD0 is the model as loaded. LOD1 is made here once at load: foliage by stochastic pruning
// (keep a seeded share of the leaf clusters, scaled up so the canopy keeps its coverage), bark
// and other solid parts by vertex clustering. LOD2 is a baked impostor. See cull/simplify.ts.

/** Share of leaf clusters LOD1 keeps, and the bark clustering cell (m). */
const LOD1_KEEP = 0.3;
const LOD1_CELL = 0.15;
/** LOD0 inside 25 m, LOD1 to `far`, impostors beyond. */
const BANDS: LodBands = { near: NEAR_ZONE, far: 150, band: 2, hysteresis: 1 };

function withPositionsAndIndex(src: BufferGeometry, mesh: IndexedMesh): BufferGeometry {
  const g = new BufferGeometry();
  for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
  g.setAttribute("position", new BufferAttribute(mesh.positions, 3));
  g.setIndex(new BufferAttribute(mesh.index, 1));
  g.computeBoundingSphere();
  return g;
}

function indexed(g: BufferGeometry): IndexedMesh {
  const pos = g.getAttribute("position").array as Float32Array;
  const index = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
  return { positions: Float32Array.from(pos), index };
}

function lod1Part(part: LodPart, leaf: boolean, seed: number): LodPart {
  const src = indexed(part.geometry);
  const mesh = leaf ? pruneClusters(src, LOD1_KEEP, seed) : clusterVertices(src, LOD1_CELL);
  return { ...part, geometry: withPositionsAndIndex(part.geometry, mesh) };
}

// ---------------------------------------------------------------------------
// Rendering

type ModelGroup = { id: ModelId; lod0: LodPart[]; lod1: LodPart[]; items: Instance[] };

function instanceData(items: Instance[], center: Vector3, radius: number) {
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
    colors.set([it.tint, it.tint, it.tint], i * 3);
    c.copy(center).applyMatrix4(m);
    return { x: c.x, y: c.y, z: c.z, r: radius * it.s };
  });
  return { matrices, colors, units: singleUnits(spheres) };
}

/** One species: its instances culled, LOD-selected and crossfaded by the CullSystem. */
function treeBuild(group: ModelGroup): CullModelBuild {
  return () => {
    const { center, radius } = partsSphere(group.lod0);
    const impostor = createImpostor(group.lod0);
    const { matrices, colors, units } = instanceData(group.items, center, radius);
    return {
      spec: {
        name: group.id,
        levels: [group.lod0, group.lod1, [impostor.part]],
        bands: BANDS,
        units,
        matrices,
        colors,
        castShadow: true,
        lod2Ready: impostor.ready,
      },
      dispose: impostor.dispose,
    };
  };
}

export function Trees() {
  const gltfs = useLoader(GLTFLoader, IDS.map((id) => BASE + MODELS[id].file));
  const texNames = useMemo(() => [...new Set(IDS.flatMap((id) => Object.values(MODELS[id].parts as Record<string, Look>).flatMap((l) => [l.map, l.alpha]).filter(Boolean) as string[]))], []);
  const texList = useLoader(TextureLoader, texNames.map((n) => BASE + n));
  const time = useMemo(() => ({ value: 0 }), []);

  const groups = useMemo(() => {
    const textures: Record<string, Texture> = {};
    texNames.forEach((n, i) => (textures[n] = prep(texList[i], !n.includes("mask"))));
    const placed = placeTrees();
    return IDS.flatMap((id, gi): (ModelGroup & { build: CullModelBuild })[] => {
      const items = placed[id];
      if (items.length === 0) return [];
      const scene = gltfs[gi].scene;
      scene.updateMatrixWorld(true);
      const lod0: LodPart[] = [];
      const lod1: LodPart[] = [];
      scene.traverse((obj) => {
        if (!(obj instanceof Mesh)) return;
        const part = (Array.isArray(obj.material) ? obj.material[0] : obj.material).name as string;
        const look = (MODELS[id].parts as Record<string, Look>)[part];
        if (!look) return;
        const geometry = (obj.geometry as BufferGeometry).clone().applyMatrix4(obj.matrixWorld);
        const { material, depth } = makeMaterials(look, textures, time);
        const p: LodPart = { geometry, material, depthMaterial: depth };
        lod0.push(p);
        lod1.push(lod1Part(p, !!look.leaf, 7919 * (gi + 1) + lod0.length));
      });
      const group = { id, lod0, lod1, items };
      return [{ ...group, build: treeBuild(group) }];
    });
  }, [gltfs, texList, texNames, time]);

  useFrame((_, dt) => {
    time.value += dt;
  });

  return (
    <group>
      {groups.map((g) => (
        <CullModelView key={g.id} build={g.build} />
      ))}
    </group>
  );
}
