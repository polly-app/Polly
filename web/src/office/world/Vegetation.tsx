// Procedural bushes and shoreline rocks, drawn as instanced meshes (trees are real models, see Trees.tsx).
// Each species has a few seeded variants so repeats are hard to spot.

import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DodecahedronGeometry,
  DoubleSide,
  Euler,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { nearLot } from "./city";
import { useDetailCull } from "./detailCull";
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

function blob(radius: number, seed: number, amount: number): BufferGeometry {
  const noise = createNoise2D(seed);
  const g = weld(new IcosahedronGeometry(radius, 2));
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

function bush(seed: number): BufferGeometry {
  const r = mulberry32(seed);
  const leaf = LEAVES[Math.floor(r() * LEAVES.length)];
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const g = blob(0.6 + r() * 0.5, seed * 7 + i, 0.25);
    const a = r() * TAU;
    g.translate(Math.cos(a) * 0.6, 0.45 + r() * 0.3, Math.sin(a) * 0.6);
    paint(g, leaf, (y) => 0.6 + 0.4 * smoothstep(0, 1.4, y));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

function rock(seed: number): BufferGeometry {
  const noise = createNoise2D(seed);
  const g = weld(new DodecahedronGeometry(1, 1));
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
  return out;
}

// ---------------------------------------------------------------------------
// Rendering

function Instances({ geometry, material, items }: { geometry: BufferGeometry; material: Material; items: Instance[] }) {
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
      mesh.setColorAt(i, c.setRGB(it.tint * (1 + it.hue), it.tint, it.tint * (1 - it.hue)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  // Far bushes and rocks are hidden while the player is inside the HQ (rocks reach about 3 m).
  useDetailCull(ref, items, 6);
  if (items.length === 0) return null;
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} castShadow receiveShadow />;
}

/** Foliage material with a gentle wind sway that grows with height above the ground. */
function foliageMaterial(time: { value: number }, doubleSided = false): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: doubleSided ? DoubleSide : undefined });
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
    const build: Record<Species, { make: (seed: number) => BufferGeometry; material: Material }> = {
      bush: { make: bush, material: foliage },
      rock: { make: rock, material: stone },
    };
    return (Object.keys(placed) as Species[]).flatMap((sp) =>
      placed[sp].map((items, v) => ({
        key: `${sp}-${v}`,
        geometry: build[sp].make(1000 + v * 37 + sp.length),
        material: build[sp].material,
        items,
      })),
    );
  }, [time]);

  useFrame((_, dt) => {
    time.value += dt;
  });

  return (
    <group>
      {groups.map((g) => (
        <Instances key={g.key} geometry={g.geometry} material={g.material} items={g.items} />
      ))}
    </group>
  );
}
