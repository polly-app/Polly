// Debug views for pictures: a temporary change to how the office draws, applied for one shot
// and fully undone after (`debugView("none")`). Nothing here is saved or reaches a store.
//
//   wireframe  every mesh material drawn as wireframe (exact triangles of what draws).
//   normals    scene.overrideMaterial = MeshNormalMaterial (view-space normals). Approximate:
//              alpha cut-outs (leaves, fences) draw solid, lines and points draw oddly.
//   overdraw   scene.overrideMaterial = additive, no depth test, black background: brighter is
//              more layers. Approximate: real overdraw has depth testing and early-z; shadow
//              passes are not shown.
//   lightmap   each mesh's material swapped for an unlit one showing only its lightMap times its
//              intensity (the uv set the map names). Dark slate: no lightMap.
//   ao         the same with only the aoMap. White is unoccluded; dark slate: no aoMap.
//   collision  boxes drawn over the scene: interior blockers of the current floor (exact: what
//              the body slides against; red walls, orange core, yellow furniture, cyan glass and
//              partitions), the wall octagon (red), tower footprints outdoors (magenta, from the
//              lot data, drawn at the player's height), and the world box of each static mesh
//              collider whose BVH is built (green; the BVH itself is per triangle, so the box is
//              looser than what blocks). Queued colliders are not shown.
//   none       undoes the active view.

import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  type Material,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  MeshNormalMaterial,
  type Object3D,
  type Scene,
  type Texture,
} from "three";
import { playerPose } from "../explore/Explorer";
import { frames } from "./canvas";
import { type DevBlocker, groundY, interiorBlockers, interiorWalls, isMeshCollider, towerFootprints } from "./collision";
import { materialsOf, officeState, worldBox } from "./sceneInfo";

export const DEBUG_MODES = ["wireframe", "collision", "overdraw", "lightmap", "ao", "normals", "none"] as const;
export type DebugMode = (typeof DEBUG_MODES)[number];

/** Which modes are approximate, in words, for the tool results. */
export const DEBUG_NOTES: Record<DebugMode, string> = {
  wireframe: "exact: every drawn mesh as wireframe",
  normals: "approximate: alpha cut-outs draw solid; lines and points draw oddly",
  overdraw: "approximate: additive with no depth test (real overdraw has depth testing); brighter = more layers; shadow passes not shown",
  lightmap: "lightMap x intensity only, unlit; dark slate = no lightMap; instance colours still tint; maps set in custom shaders are not seen",
  ao: "aoMap only, unlit; white = unoccluded; dark slate = no aoMap",
  collision: "interior blockers and walls exact; outdoor mesh colliders as world boxes (looser than the BVH), queued ones missing; tower footprints at the player's height",
  none: "normal drawing",
};

/** A dark slate: far from both a lit lightmap and white (unoccluded) AO. */
const NO_MAP = new Color(0x2a3140);

let active: { mode: DebugMode; undo: () => void } | null = null;

export type DebugResult = { mode: DebugMode; note: string; changed: number };

/** Applies a debug view (undoing any other first), then waits a few frames so the next picture shows it. */
export async function debugView(mode: DebugMode): Promise<DebugResult> {
  if (!DEBUG_MODES.includes(mode)) throw new Error(`debug must be one of ${DEBUG_MODES.join(", ")}.`);
  clearDebugView();
  if (mode === "none") return { mode, note: DEBUG_NOTES.none, changed: 0 };
  const { scene } = officeState();
  let changed = 0;
  let undo: () => void;
  try {
    ({ undo, changed } = apply(mode, scene));
  } catch (e) {
    clearDebugView();
    throw e;
  }
  active = { mode, undo };
  // New programs compile on the first frames; three's frames after that show the view.
  await frames(4);
  return { mode, note: DEBUG_NOTES[mode], changed };
}

/** Undoes the active view, if any. Safe to call any time. */
export function clearDebugView(): void {
  const a = active;
  active = null;
  a?.undo();
}

export const activeDebugView = (): DebugMode => active?.mode ?? "none";

function apply(mode: Exclude<DebugMode, "none">, scene: Scene): { undo: () => void; changed: number } {
  switch (mode) {
    case "wireframe":
      return wireframe(scene);
    case "normals":
      return override(scene, new MeshNormalMaterial(), false);
    case "overdraw":
      return override(scene, new MeshBasicMaterial({ color: new Color(0.09, 0.045, 0.02), blending: AdditiveBlending, transparent: true, depthTest: false, depthWrite: false, fog: false }), true);
    case "lightmap":
      return swapMaterials(scene, (m) => {
        const s = m as MeshStandardMaterial;
        // MeshBasicMaterial divides the light map by PI; times PI shows the texel as baked.
        return s.lightMap ? unlit(m, { lightMap: s.lightMap, lightMapIntensity: (s.lightMapIntensity ?? 1) * Math.PI }) : unlit(m, { color: NO_MAP });
      });
    case "ao":
      return swapMaterials(scene, (m) => {
        const s = m as MeshStandardMaterial;
        return s.aoMap ? unlit(m, { aoMap: s.aoMap, aoMapIntensity: s.aoMapIntensity ?? 1 }) : unlit(m, { color: NO_MAP });
      });
    case "collision":
      return collision(scene);
  }
}

function wireframe(scene: Scene) {
  const prev = new Map<Material, boolean>();
  scene.traverse((o) => {
    for (const m of materialsOf(o)) {
      if (prev.has(m) || !("wireframe" in m)) continue;
      const w = m as Material & { wireframe: boolean };
      prev.set(m, w.wireframe);
      w.wireframe = true;
    }
  });
  return {
    changed: prev.size,
    undo: () => {
      for (const [m, w] of prev) (m as Material & { wireframe: boolean }).wireframe = w;
    },
  };
}

function override(scene: Scene, material: Material, blackBackground: boolean) {
  const prev = { override: scene.overrideMaterial, background: scene.background, fog: scene.fog };
  scene.overrideMaterial = material;
  if (blackBackground) {
    scene.background = new Color(0, 0, 0);
    scene.fog = null;
  }
  return {
    changed: 1,
    undo: () => {
      scene.overrideMaterial = prev.override;
      scene.background = prev.background;
      scene.fog = prev.fog;
      material.dispose();
    },
  };
}

type UnlitParams = { color?: Color; lightMap?: Texture; lightMapIntensity?: number; aoMap?: Texture; aoMapIntensity?: number };

/** An unlit stand-in that keeps the original's side and alpha cut-out. */
const unlit = (src: Material, p: UnlitParams): MeshBasicMaterial =>
  new MeshBasicMaterial({ color: p.color ?? new Color(1, 1, 1), side: src.side, alphaTest: src.alphaTest, fog: false, toneMapped: false, ...(p.lightMap ? { lightMap: p.lightMap, lightMapIntensity: p.lightMapIntensity } : {}), ...(p.aoMap ? { aoMap: p.aoMap, aoMapIntensity: p.aoMapIntensity } : {}) });

/** Swaps every mesh's material(s) for `make(original)`, one stand-in per original material. */
function swapMaterials(scene: Scene, make: (m: Material) => Material) {
  const made = new Map<Material, Material>();
  const prev = new Map<Mesh, Material | Material[]>();
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const swap = (m: Material) => {
      let s = made.get(m);
      if (!s) made.set(m, (s = make(m)));
      return s;
    };
    prev.set(mesh, mesh.material);
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  return {
    changed: prev.size,
    undo: () => {
      for (const [mesh, m] of prev) mesh.material = m;
      for (const s of made.values()) s.dispose();
    },
  };
}

const COLORS: Record<string, number> = { wall: 0xff3b30, core: 0xff9500, furniture: 0xffcc00, glass: 0x5ac8fa, partition: 0x5ac8fa, tower: 0xff2dd4, mesh: 0x34c759 };
/** Mesh colliders and towers farther than this from the camera are left out (a readable picture). */
const RANGE = 120;

function lineMaterial(color: number): LineBasicMaterial {
  // No fog and no tone mapping: far lines stay at full colour, so thin lines still read.
  return new LineBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, opacity: 1, fog: false, toneMapped: false });
}

function collision(scene: Scene) {
  const group = new Group();
  group.name = "__polly-debug-collision";
  group.renderOrder = 10_000;
  const materials = new Map<number, LineBasicMaterial>();
  const mat = (kind: string) => {
    const c = COLORS[kind] ?? 0xffffff;
    let m = materials.get(c);
    if (!m) materials.set(c, (m = lineMaterial(c)));
    return m;
  };
  // Lines are one device pixel wide (WebGL ignores linewidth), so each box also gets a faint fill,
  // depth-tested so it reads as a volume; its edges draw over everything.
  const fills = new Map<number, MeshBasicMaterial>();
  const fill = (kind: string) => {
    const c = COLORS[kind] ?? 0xffffff;
    let m = fills.get(c);
    if (!m) fills.set(c, (m = new MeshBasicMaterial({ color: c, transparent: true, opacity: 0.16, depthWrite: false, fog: false, toneMapped: false })));
    return m;
  };
  const cube = new BoxGeometry(1, 1, 1);
  const unitBox = new EdgesGeometry(cube);
  const owned: BufferGeometry[] = [unitBox, cube];
  const addBox = (kind: string, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw = 0) => {
    const box = new Group();
    box.position.set(cx, cy, cz);
    box.scale.set(Math.max(sx, 0.01), Math.max(sy, 0.01), Math.max(sz, 0.01));
    box.rotation.y = yaw;
    const l = new LineSegments(unitBox, mat(kind));
    l.renderOrder = 10_001;
    const f = new Mesh(cube, fill(kind));
    f.renderOrder = 10_000;
    box.add(f, l);
    group.add(box);
  };
  const segments = new Map<string, number[]>();
  const addSeg = (kind: string, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    let s = segments.get(kind);
    if (!s) segments.set(kind, (s = []));
    s.push(ax, ay, az, bx, by, bz);
  };
  /** A vertical wall face as its outline: bottom, top and the two ends. */
  const addWall = (kind: string, ax: number, az: number, bx: number, bz: number, y0: number, y1: number) => {
    addSeg(kind, ax, y0, az, bx, y0, bz);
    addSeg(kind, ax, y1, az, bx, y1, bz);
    addSeg(kind, ax, y0, az, ax, y1, az);
    addSeg(kind, bx, y0, bz, bx, y1, bz);
  };

  let count = 0;
  const blockers: DevBlocker[] = interiorBlockers();
  for (const b of blockers) {
    addBox(b.kind, b.cx, (b.y0 + b.y1) / 2, b.cz, b.hx * 2, b.y1 - b.y0, b.hz * 2, b.yaw);
    count++;
  }
  for (const w of interiorWalls()) {
    addWall("wall", w.ax, w.az, w.bx, w.bz, w.y0, w.y1);
    count++;
  }
  const { camera } = officeState();
  const cam = camera.position;
  if (blockers.length === 0) {
    const y0 = groundY();
    const y1 = y0 + 4;
    for (const o of towerFootprints(playerPose.x, playerPose.z, RANGE)) {
      count++;
      if (o.kind === "box") addBox("tower", o.box.cx, (y0 + y1) / 2, o.box.cz, o.box.hx * 2, y1 - y0, o.box.hz * 2, o.box.yaw);
      else if (o.kind === "segment") addWall("tower", o.ax, o.az, o.bx, o.bz, y0, y1);
      else {
        const n = 24;
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2;
          const a1 = ((i + 1) / n) * Math.PI * 2;
          addWall("tower", o.x + Math.sin(a0) * o.r, o.z + Math.cos(a0) * o.r, o.x + Math.sin(a1) * o.r, o.z + Math.cos(a1) * o.r, y0, y1);
        }
      }
    }
  }
  scene.traverseVisible((o: Object3D) => {
    if (!isMeshCollider(o)) return;
    const b = worldBox(o);
    if (!b) return;
    const cx = (b.min[0] + b.max[0]) / 2;
    const cz = (b.min[2] + b.max[2]) / 2;
    if (Math.hypot(cx - cam.x, cz - cam.z) > RANGE + Math.hypot(b.max[0] - b.min[0], b.max[2] - b.min[2]) / 2) return;
    addBox("mesh", cx, (b.min[1] + b.max[1]) / 2, cz, b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
    count++;
  });
  for (const [kind, pts] of segments) {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pts, 3));
    owned.push(g);
    const l = new LineSegments(g, mat(kind));
    l.renderOrder = 10_000;
    l.frustumCulled = false;
    group.add(l);
  }
  scene.add(group);
  return {
    changed: count,
    undo: () => {
      scene.remove(group);
      for (const g of owned) g.dispose();
      for (const m of materials.values()) m.dispose();
      for (const m of fills.values()) m.dispose();
    },
  };
}
