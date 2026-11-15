// Real tree models (converted from the downloaded FBX packs to small GLBs in public/models/trees),
// drawn as instanced meshes and placed by terrain: palms on the beach, woods inland, pines on the
// forest edges. Placement is seeded, so the island looks the same on every launch.

import { useFrame, useLoader } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Euler,
  FrontSide,
  InstancedMesh,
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
import { useDetailCull } from "./detailCull";
import { mulberry32, smoothstep } from "./noise";
import { forestAmount, groundHeight, ISLAND_RADIUS, nearestRoad, PLAZA_RADIUS, ROAD_WIDTH } from "./island";

const BASE = `${import.meta.env.BASE_URL}models/trees/`;
const TAU = Math.PI * 2;

type Look = { map?: string; alpha?: string; color?: string; leaf?: boolean };
type Model = { file: string; radius: number; parts: Record<string, Look> };

const GLEDITSIA_BARK: Look = { map: "gleditsia_bark.jpg" };
const MODELS = {
  gleditsia_1: { file: "gleditsia_1.glb", radius: 5.5, parts: { bark: GLEDITSIA_BARK, leaf: { map: "gleditsia_leaf_b.jpg", alpha: "gleditsia_leaf_mask.jpg", leaf: true } } },
  gleditsia_3: { file: "gleditsia_3.glb", radius: 5.8, parts: { bark: GLEDITSIA_BARK, leaf: { map: "gleditsia_leaf_a.jpg", alpha: "gleditsia_leaf_mask.jpg", leaf: true } } },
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
    else if (q < 0.6) id = (["gleditsia_1", "gleditsia_3", "gleditsia_5"] as const)[Math.floor(r() * 3)];
    else id = "leafy";
    if (road < clearance + MODELS[id].radius * s * 0.7) continue;
    if (nearLot(x, z, MODELS[id].radius * s * 0.6)) continue;
    add(id, x, z, s);
  }
  // Street trees in the towers' planters.
  STREET_TREES.forEach((t, i) => {
    const id = (["gleditsia_5", "gleditsia_1", "gleditsia_3"] as const)[i % 3];
    out[id].push({ x: t.x, y: t.y, z: t.z, ry: r() * TAU, s: 0.62, tint: 0.95 + r() * 0.1 });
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
// Rendering

function TreeInstances({ geometry, material, depth, items, radius }: { geometry: BufferGeometry; material: MeshStandardMaterial; depth?: MeshDepthMaterial; items: Instance[]; radius: number }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    const p = new Vector3();
    const s = new Vector3();
    const c = new Color();
    items.forEach((it, i) => {
      m.compose(p.set(it.x, it.y, it.z), q.setFromEuler(e.set(0, it.ry, 0)), s.setScalar(it.s));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.setScalar(it.tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (depth) mesh.customDepthMaterial = depth;
  }, [items, depth]);
  // Far trees are hidden while the player is inside the HQ.
  useDetailCull(ref, items, radius);
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} castShadow receiveShadow />;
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
    return IDS.flatMap((id, gi) => {
      const items = placed[id];
      if (items.length === 0) return [];
      const scene = gltfs[gi].scene;
      scene.updateMatrixWorld(true);
      const parts: { key: string; geometry: BufferGeometry; material: MeshStandardMaterial; depth?: MeshDepthMaterial; items: Instance[]; radius: number }[] = [];
      scene.traverse((obj) => {
        if (!(obj instanceof Mesh)) return;
        const part = (Array.isArray(obj.material) ? obj.material[0] : obj.material).name as string;
        const look = (MODELS[id].parts as Record<string, Look>)[part];
        if (!look) return;
        const geometry = (obj.geometry as BufferGeometry).clone().applyMatrix4(obj.matrixWorld);
        // Largest canopy: model radius at the biggest scale placed (1.3 x 1.3 for beach palms).
        parts.push({ key: `${id}-${part}-${parts.length}`, geometry, ...makeMaterials(look, textures, time), items, radius: MODELS[id].radius * 1.7 });
      });
      return parts;
    });
  }, [gltfs, texList, texNames, time]);

  useFrame((_, dt) => {
    time.value += dt;
  });

  return (
    <group>
      {groups.map((g) => (
        <TreeInstances key={g.key} geometry={g.geometry} material={g.material} depth={g.depth} items={g.items} radius={g.radius} />
      ))}
    </group>
  );
}
