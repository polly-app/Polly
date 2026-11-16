// The Cull_Unit registry. World components (Trees, Vegetation) register a model: its LOD parts,
// its units (one per tree, or one per 16 m chunk of bushes) and its instance transforms. The
// registry builds the instanced meshes; CullSystem calls `update` once per main-camera render
// with the camera frustum and the shadow cascade, and each model writes only the instances that
// are drawn into its buffers.
//
// Per model and per LOD level, every part (bark, leaves) shares one set of instance buffers, so a
// level costs one buffer upload however many parts it has. Meshes:
// - color[L]: drawn by the camera, dithered, `castShadow` false.
// - cascade[L] (L = 0, 1): the shadow casters inside the cascade volume, on SHADOW_DYNAMIC only.
// - static: every instance at LOD1, on SHADOW_STATIC only (the Static_Shadow_Map), written once.
//   The reflection probes draw this set too (see `setFullView`), because a probe looks every way.
//
// Characters and other single objects can register a bounding sphere (`registerSphere`) and read
// back whether it is in view, how far it is and how much of it the cascade covers.

import {
  type BufferAttribute,
  BufferGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  DynamicDrawUsage,
} from "three";
import { markSceneChange } from "../shadows/sceneChange";
import { SHADOW_DYNAMIC, SHADOW_STATIC } from "../shadows/layers";
import type { Chunks } from "./chunks";
import { DITHER_ATTRIBUTE, applyDither } from "./ditherMaterial";
import {
  detailGate,
  ditherCode,
  type Lod,
  type LodBands,
  type PackedPlanes,
  selectAll,
  selectShadowCasters,
  type Sphere,
} from "./lodSelect";

export type LodPart = { geometry: BufferGeometry; material: Material; depthMaterial?: Material };

export type CullModelSpec = {
  name: string;
  /** Parts per level. An empty LOD1 reuses LOD0; an empty LOD2 reuses LOD1. */
  levels: [LodPart[], LodPart[], LodPart[]];
  bands: LodBands;
  units: Chunks;
  /** 16 floats per instance, in instance order (column-major, as three.js stores them). */
  matrices: Float32Array;
  /** 3 floats per instance, or none. */
  colors?: Float32Array;
  castShadow: boolean;
  /**
   * Whether it also casts into the Shadow_Cascade (default true). Small static things (the plants
   * in planters) can cast into the Static_Shadow_Map alone, saving a per-frame shadow pass.
   */
  cascadeShadow?: boolean;
  /** Whether LOD2 can draw yet (an impostor that is not baked yet cannot). Default: always. */
  lod2Ready?: () => boolean;
};

export type CullFrame = {
  camera: { x: number; y: number; z: number; planes: PackedPlanes };
  /** The cascade volume, or null when the cascade is parked (no dynamic shadow casters needed). */
  cascade: PackedPlanes | null;
  /** The Detail_Cull gate while Interior_Active: units beyond `dist` of (x, z) are not drawn. */
  detail: { x: number; z: number; dist: number } | null;
};

type Level = {
  meshes: InstancedMesh[];
  matrix: InstancedBufferAttribute;
  color: InstancedBufferAttribute | null;
  dither: InstancedBufferAttribute;
  count: number;
};

function geometryView(src: BufferGeometry, extra: Record<string, BufferAttribute>): BufferGeometry {
  const g = new BufferGeometry();
  g.index = src.index;
  for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
  for (const [k, a] of Object.entries(extra)) g.setAttribute(k, a);
  g.groups = src.groups;
  g.drawRange = src.drawRange;
  g.boundingBox = src.boundingBox;
  g.boundingSphere = src.boundingSphere;
  return g;
}

const FADE_STEPS = 32;

export class CullModel {
  readonly group = new Group();
  readonly name: string;
  readonly spec: CullModelSpec;
  private readonly color: Level[];
  private readonly cascade: Level[];
  private readonly staticMeshes: InstancedMesh[] = [];
  private readonly n: number;
  private readonly prev: Uint8Array;
  private readonly out: { lod: Uint8Array; next: Uint8Array; visible: Uint8Array; fade: Float32Array };
  private readonly casters: Uint8Array;
  private readonly signature: Uint16Array;
  private readonly lastSignature: Uint16Array;
  private first = true;
  private fullView = false;
  /** Instances drawn per level in the last update (color), for stats. */
  readonly drawn = [0, 0, 0];

  constructor(spec: CullModelSpec) {
    this.spec = spec;
    this.name = spec.name;
    this.group.name = `cull:${spec.name}`;
    const units = spec.units;
    this.n = units.count;
    const instances = spec.matrices.length / 16;
    const levels = spec.levels.map((parts, i) => (parts.length ? parts : spec.levels[i - 1].length ? spec.levels[i - 1] : spec.levels[0]));

    const makeLevel = (parts: LodPart[], role: "color" | "cascade"): Level => {
      const matrix = new InstancedBufferAttribute(new Float32Array(instances * 16), 16).setUsage(DynamicDrawUsage);
      const color = spec.colors ? new InstancedBufferAttribute(new Float32Array(instances * 3), 3).setUsage(DynamicDrawUsage) : null;
      const dither = new InstancedBufferAttribute(new Float32Array(instances), 1).setUsage(DynamicDrawUsage);
      const meshes = parts.map((p) => {
        const material = role === "color" ? applyDither(p.material) : p.material;
        const mesh = new InstancedMesh(geometryView(p.geometry, { [DITHER_ATTRIBUTE]: dither }), material, instances);
        mesh.instanceMatrix = matrix;
        mesh.instanceColor = color;
        mesh.count = 0;
        mesh.visible = false;
        mesh.frustumCulled = false;
        if (role === "color") {
          mesh.castShadow = false;
          mesh.receiveShadow = true;
        } else {
          mesh.castShadow = true;
          mesh.receiveShadow = false;
          mesh.layers.set(SHADOW_DYNAMIC);
          if (p.depthMaterial) mesh.customDepthMaterial = p.depthMaterial;
        }
        this.group.add(mesh);
        return mesh;
      });
      return { meshes, matrix, color, dither, count: 0 };
    };

    this.color = levels.map((parts) => makeLevel(parts, "color"));
    this.cascade = spec.castShadow && spec.cascadeShadow !== false ? [makeLevel(levels[0], "cascade"), makeLevel(levels[1], "cascade")] : [];

    if (spec.castShadow) {
      // Every instance at LOD1, once, for the static map (and the reflection probes).
      const matrix = new InstancedBufferAttribute(new Float32Array(instances * 16), 16);
      const color = spec.colors ? new InstancedBufferAttribute(spec.colors.slice(), 3) : null;
      const dither = new InstancedBufferAttribute(new Float32Array(instances), 1);
      matrix.array.set(spec.matrices);
      for (const p of levels[1]) {
        const mesh = new InstancedMesh(geometryView(p.geometry, { [DITHER_ATTRIBUTE]: dither }), applyDither(p.material), instances);
        mesh.instanceMatrix = matrix;
        mesh.instanceColor = color;
        mesh.count = instances;
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.layers.set(SHADOW_STATIC);
        if (p.depthMaterial) mesh.customDepthMaterial = p.depthMaterial;
        this.group.add(mesh);
        this.staticMeshes.push(mesh);
      }
    }

    this.prev = new Uint8Array(this.n);
    this.out = { lod: new Uint8Array(this.n), next: new Uint8Array(this.n), visible: new Uint8Array(this.n), fade: new Float32Array(this.n) };
    this.casters = new Uint8Array(this.n);
    this.signature = new Uint16Array(this.n);
    this.lastSignature = new Uint16Array(this.n);
  }

  /** Runs culling and LOD selection for one main-camera frame and rewrites the drawn instances. */
  update(frame: CullFrame): void {
    this.setFullView(false);
    const { units } = this.spec;
    const { out, casters } = this;
    selectAll(frame.camera, units, this.prev, this.spec.bands, out);
    if (frame.detail) detailGate(units, frame.detail.x, frame.detail.z, frame.detail.dist, out.visible);
    if (frame.cascade && this.cascade.length) selectShadowCasters(frame.cascade, units, casters);
    else casters.fill(0);

    const lod2 = this.spec.lod2Ready ? this.spec.lod2Ready() : true;
    let changed = this.first;
    for (let u = 0; u < this.n; u++) {
      let lod = out.lod[u];
      let next = out.next[u];
      if (!lod2) {
        if (lod === 2) lod = 1;
        if (next === 2) next = 1;
      }
      const fade = lod === next ? FADE_STEPS : Math.round(out.fade[u] * FADE_STEPS);
      const sig = out.visible[u] | (lod << 1) | (next << 3) | (casters[u] << 5) | (fade << 6);
      this.signature[u] = sig;
      if (sig !== this.lastSignature[u]) changed = true;
    }
    if (!changed) return;
    this.first = false;
    this.lastSignature.set(this.signature);
    this.write();
  }

  private write(): void {
    const { units, matrices, colors } = this.spec;
    const { order, start } = units;
    for (const l of this.color) l.count = 0;
    for (const l of this.cascade) l.count = 0;
    const put = (level: Level, u: number, code: number) => {
      const m = level.matrix.array as Float32Array;
      const c = level.color ? (level.color.array as Float32Array) : null;
      const d = level.dither.array as Float32Array;
      for (let j = start[u]; j < start[u + 1]; j++) {
        const i = order[j];
        const k = level.count++;
        m.set(matrices.subarray(i * 16, i * 16 + 16), k * 16);
        if (c && colors) c.set(colors.subarray(i * 3, i * 3 + 3), k * 3);
        d[k] = code;
      }
    };
    for (let u = 0; u < this.n; u++) {
      const sig = this.signature[u];
      const visible = sig & 1;
      const lod = ((sig >> 1) & 3) as Lod;
      const next = ((sig >> 3) & 3) as Lod;
      const caster = (sig >> 5) & 1;
      const fade = (sig >> 6) / FADE_STEPS;
      if (visible) {
        if (lod === next) put(this.color[lod], u, 0);
        else {
          if (fade > 0) put(this.color[lod], u, ditherCode(lod, next, fade));
          if (fade < 1) put(this.color[next], u, ditherCode(next, lod, 1 - fade));
        }
      }
      // Shadows follow the held level without dither: LOD0 near, LOD1 for everything farther.
      if (caster) put(this.cascade[lod === 0 ? 0 : 1], u, 0);
    }
    const flush = (l: Level, i: number, drawnSlot: number | null) => {
      l.matrix.clearUpdateRanges();
      l.matrix.addUpdateRange(0, l.count * 16);
      l.matrix.needsUpdate = true;
      if (l.color) {
        l.color.clearUpdateRanges();
        l.color.addUpdateRange(0, l.count * 3);
        l.color.needsUpdate = true;
      }
      l.dither.clearUpdateRanges();
      l.dither.addUpdateRange(0, l.count);
      l.dither.needsUpdate = true;
      for (const mesh of l.meshes) {
        mesh.count = l.count;
        mesh.visible = l.count > 0;
      }
      if (drawnSlot !== null) this.drawn[drawnSlot] = l.count;
      void i;
    };
    this.color.forEach((l, i) => flush(l, i, i));
    this.cascade.forEach((l, i) => flush(l, i, null));
  }

  /**
   * Shows every instance to cameras other than the main one, such as the towers' reflection
   * probes, which look every way: the farthest level that can draw (impostors once baked, else
   * LOD1), every instance, no dither. `update` switches back and rewrites the culled set.
   */
  setFullView(on: boolean): void {
    if (on === this.fullView) return;
    this.fullView = on;
    if (!on) {
      this.first = true; // the next update rewrites the buffers the full view used
      return;
    }
    const lod2 = this.spec.lod2Ready ? this.spec.lod2Ready() : true;
    const full = this.color[lod2 ? 2 : 1];
    const { matrices, colors } = this.spec;
    const n = matrices.length / 16;
    (full.matrix.array as Float32Array).set(matrices);
    if (full.color && colors) (full.color.array as Float32Array).set(colors);
    (full.dither.array as Float32Array).fill(0, 0, n);
    for (const l of this.color) {
      if (l === full) continue;
      for (const m of l.meshes) m.visible = false;
    }
    full.count = n;
    for (const a of [full.matrix, full.color, full.dither]) {
      if (!a) continue;
      a.clearUpdateRanges();
      a.needsUpdate = true;
    }
    for (const m of full.meshes) {
      m.count = n;
      m.visible = n > 0;
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof InstancedMesh) o.geometry.dispose();
    });
  }
}

// ---------------------------------------------------------------------------
// Registry

const models = new Set<CullModel>();

/** Creates and registers a model. The caller adds `model.group` to the scene and calls the returned function to remove it. */
export function registerCullModel(spec: CullModelSpec): { model: CullModel; unregister: () => void } {
  const model = new CullModel(spec);
  models.add(model);
  // New static casters: the static shadow map must be redrawn.
  if (spec.castShadow) markSceneChange();
  return {
    model,
    unregister: () => {
      if (!models.delete(model)) return;
      model.dispose();
      if (spec.castShadow) markSceneChange();
    },
  };
}

export const cullModels = (): ReadonlySet<CullModel> => models;

/** Runs `fn` with every model in full view (for renders by other cameras). */
export function withFullView(fn: () => void): void {
  models.forEach((m) => m.setFullView(true));
  try {
    fn();
  } finally {
    models.forEach((m) => m.setFullView(false));
  }
}

// ---------------------------------------------------------------------------
// Single spheres (characters)

export type SphereState = {
  /** The sphere meets the camera frustum. */
  inFrustum: boolean;
  /** Distance from the camera to the sphere's surface (0 inside). */
  distance: number;
  /** The sphere meets the shadow cascade volume. */
  inCascade: boolean;
};

type SphereEntry = { get: (out: Sphere) => void; state: SphereState; sphere: Sphere };
const spheres = new Map<string, SphereEntry>();

/**
 * Registers a single bounding sphere under an id. `get` writes the current sphere; CullSystem
 * calls it once per frame and updates the returned state in place. Returns the state and an
 * unregister function.
 */
export function registerSphere(id: string, get: (out: Sphere) => void): { state: SphereState; unregister: () => void } {
  const entry: SphereEntry = { get, state: { inFrustum: true, distance: 0, inCascade: false }, sphere: { x: 0, y: 0, z: 0, r: 0 } };
  spheres.set(id, entry);
  return { state: entry.state, unregister: () => void (spheres.get(id) === entry && spheres.delete(id)) };
}

export function updateSpheres(frame: CullFrame): void {
  const { camera, cascade } = frame;
  const inside = (planes: PackedPlanes, s: Sphere) => {
    for (let i = 0; i < planes.length; i += 4) if (planes[i] * s.x + planes[i + 1] * s.y + planes[i + 2] * s.z + planes[i + 3] < -s.r) return false;
    return true;
  };
  spheres.forEach((e) => {
    e.get(e.sphere);
    const s = e.sphere;
    e.state.inFrustum = inside(camera.planes, s);
    e.state.distance = Math.max(0, Math.hypot(s.x - camera.x, s.y - camera.y, s.z - camera.z) - s.r);
    e.state.inCascade = cascade ? inside(cascade, s) : false;
  });
}
