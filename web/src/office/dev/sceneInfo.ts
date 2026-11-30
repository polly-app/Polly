// scene_query and pick for the dev tools: objects in the office scene as small plain rows (name,
// path, world box, triangles, materials, baked maps, collision, building and floor). Read-only;
// the scene is never changed.

import { Box3, type BufferGeometry, Frustum, type InstancedMesh, type Material, Matrix4, type Mesh, type MeshStandardMaterial, type Object3D, Raycaster, Vector2, Vector3 } from "three";
import { currentBuilding } from "../interior/building";
import { floorY } from "../interior/dimensions";
import { frameLot } from "../interior/hqFrame";
import { INTERIOR_ROOT } from "../interior/Interior";
import { interiorSession } from "../interior/interiorStore";
import { officeRoot } from "./canvas";
import { colliderOf, type DevBlocker, interiorBlockers } from "./collision";
import { type Aabb, distanceToBox, levelAt, nameMatcher, ndcOf, round, shortPath } from "./devMath";
import { toPlain } from "./plain";

export function officeState() {
  const store = officeRoot();
  if (!store) throw new Error("The office canvas is not on the page yet.");
  return store.getState();
}

const isMesh = (o: Object3D): o is Mesh => (o as Mesh).isMesh === true;

/** The materials of a mesh (or none) as a list. */
export const materialsOf = (o: Object3D): Material[] => {
  const m = (o as Mesh).material as Material | Material[] | undefined;
  return !m ? [] : Array.isArray(m) ? m : [m];
};

export const materialName = (m: Material): string => m.name || m.type;

/** Triangles one draw of this mesh's geometry gives, times its instances. 0 for lines and points. */
export function meshTriangles(o: Object3D): number {
  if (!isMesh(o) || !o.geometry) return 0;
  const g = o.geometry as BufferGeometry;
  const n = g.index ? g.index.count : (g.getAttribute("position")?.count ?? 0);
  const count = Math.max(0, Math.min(n - g.drawRange.start, g.drawRange.count));
  return Math.floor(count / 3) * instancesOf(o);
}

/** InstancedMesh's drawn count, else 1. */
export const instancesOf = (o: Object3D): number => ((o as InstancedMesh).isInstancedMesh ? (o as InstancedMesh).count : 1);

/** Visible itself and every ancestor up to the scene. */
export function shown(o: Object3D): boolean {
  for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** The names from the scene down to `o` (the scene's own name left out). */
function chain(o: Object3D): string[] {
  const out: string[] = [];
  for (let p: Object3D | null = o; p && p.parent; p = p.parent) out.push(p.name);
  return out.reverse();
}

export const pathOf = (o: Object3D, keep = 4): string => shortPath(chain(o), keep);

/** The nearest named ancestor (not the object itself), or "". */
export function namedParent(o: Object3D): string {
  for (let p = o.parent; p && p.parent; p = p.parent) if (p.name) return p.name;
  return "";
}

let floorTable: { key: string; floors: Array<[number, number]> } | null = null;
/** [level, floorY] for the current building's storeys, cached per building. */
function floorsOfBuilding(): Array<[number, number]> {
  const b = currentBuilding();
  const key = `${b.id}|${frameLot().baseY}`;
  if (floorTable?.key !== key) {
    const top = Math.min(b.maxLevel + (b.special ? 3 : 0), 40);
    floorTable = { key, floors: Array.from({ length: top + 1 }, (_, l) => [l, floorY(l, frameLot().baseY)] as [number, number]) };
  }
  return floorTable.floors;
}

/**
 * Building and floor of an object: under the interior root it is the current building, on the
 * floor the player is on when its floor group is the one shown, else the storey its height falls
 * in (floors past the storeys are drawn in one of them, so that is a guess). Else "outdoors".
 */
export function whereOf(o: Object3D, worldY: number): { building: string; floor: number | null } {
  let floorGroup: Object3D | null = null;
  for (let p: Object3D | null = o; p; p = p.parent) {
    if (p.name === INTERIOR_ROOT) {
      const onShown = interiorSession.active && floorGroup !== null && floorGroup.visible;
      return { building: currentBuilding().id, floor: onShown ? interiorSession.level : levelAt(worldY, floorsOfBuilding()) };
    }
    floorGroup = p;
  }
  return { building: "outdoors", floor: null };
}

const box = new Box3();
const v = new Vector3();

/** World box of an object and its children (geometry boxes, not exact for skinned meshes), or null when empty. */
export function worldBox(o: Object3D): Aabb | null {
  box.makeEmpty();
  box.setFromObject(o, false);
  if (box.isEmpty()) return null;
  return { min: box.min.toArray() as [number, number, number], max: box.max.toArray() as [number, number, number] };
}

/** Cheap world box for filtering: a mesh's geometry box moved to the world; else its position as a point. */
function quickBox(o: Object3D): Aabb {
  if (isMesh(o) && o.geometry) {
    const g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    if (g.boundingBox && !(o as InstancedMesh).isInstancedMesh) {
      box.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
      return { min: box.min.toArray() as [number, number, number], max: box.max.toArray() as [number, number, number] };
    }
    const wb = worldBox(o);
    if (wb) return wb;
  }
  o.getWorldPosition(v);
  const p = v.toArray() as [number, number, number];
  return { min: p, max: [...p] as [number, number, number] };
}

const r3 = (a: readonly number[]) => a.map((n) => round(n, 2));

export type DescribeOptions = { blockers: readonly DevBlocker[] };

/** One object as a plain row. */
export function describe(o: Object3D, opts: DescribeOptions) {
  o.updateWorldMatrix(true, false);
  const pos = o.getWorldPosition(new Vector3());
  const b = worldBox(o);
  let triangles = 0;
  let meshes = 0;
  let lightMapped = 0;
  let aoMapped = 0;
  const mats = new Set<string>();
  o.traverse((c) => {
    if (!isMesh(c)) return;
    meshes++;
    triangles += meshTriangles(c);
    const ms = materialsOf(c) as MeshStandardMaterial[];
    if (ms.some((m) => m.lightMap)) lightMapped++;
    if (ms.some((m) => m.aoMap)) aoMapped++;
    for (const m of ms) if (mats.size < 8) mats.add(materialName(m));
  });
  const where = whereOf(o, pos.y);
  const collider = colliderOf(o, b, opts.blockers);
  const userData = Object.keys(o.userData ?? {});
  return {
    id: o.id,
    name: o.name,
    type: o.type,
    path: pathOf(o),
    position: r3(pos.toArray()),
    bbox: b ? { min: r3(b.min), max: r3(b.max), size: r3(b.max.map((n, i) => n - b.min[i])) } : null,
    visible: o.visible,
    shown: shown(o),
    triangles,
    ...(isMesh(o)
      ? { lightMap: lightMapped > 0, aoMap: aoMapped > 0, ...(instancesOf(o) !== 1 ? { instances: instancesOf(o) } : {}) }
      : { children: o.children.length, meshes, lightMapped, aoMapped }),
    materials: [...mats],
    ...(userData.length ? { userData } : {}),
    ...(collider ? { collider } : {}),
    building: where.building,
    floor: where.floor,
  };
}

export type SceneQuery = { name?: string; near?: { x: number; y?: number; z: number; radius: number }; type?: string; limit?: number; shownOnly?: boolean };

/** Whether `o` is of `type`: its three.js type (any case), or "mesh" / "light" / "camera" for the kind. */
function typeMatches(o: Object3D, type: string): boolean {
  const t = type.toLowerCase();
  if (o.type.toLowerCase() === t) return true;
  const flags = o as unknown as Record<string, unknown>;
  return (t === "mesh" && flags.isMesh === true) || (t === "light" && flags.isLight === true) || (t === "camera" && flags.isCamera === true);
}

/** Objects in the office scene by name, type and/or distance; nearest first with `near`. */
export function sceneQuery(q: SceneQuery = {}) {
  if (!q.name && !q.near && !q.type) throw new Error("scene_query needs name, near or type.");
  const { scene } = officeState();
  scene.updateMatrixWorld();
  const limit = Math.min(Math.max(Math.floor(q.limit ?? 20), 1), 200);
  const named = q.name ? nameMatcher(q.name) : null;
  const near = q.near;
  const hits: Array<{ o: Object3D; d: number | null }> = [];
  let total = 0;
  scene.traverse((o) => {
    if (o === scene) return;
    if (named && !named(o.name)) return;
    if (q.type && !typeMatches(o, q.type)) return;
    if (q.shownOnly && !shown(o)) return;
    let d: number | null = null;
    if (near) {
      d = distanceToBox(near.x, near.y ?? null, near.z, quickBox(o));
      if (d > near.radius) return;
    }
    total++;
    hits.push({ o, d });
  });
  if (near) hits.sort((a, b) => (a.d ?? 0) - (b.d ?? 0));
  const blockers = interiorBlockers();
  const rows = hits.slice(0, limit).map(({ o, d }) => ({ ...(d !== null ? { distance: round(d, 2) } : {}), ...describe(o, { blockers }) }));
  return toPlain({ matched: total, shown: rows.length, objects: rows }, { items: 200, bytes: 200_000, depth: 10 });
}

export type PickAt = { x: number; y: number; limit?: number; all?: boolean } | { ndc: [number, number]; limit?: number; all?: boolean };

/**
 * Raycast from the office camera through a CSS pixel of the page (or an NDC point): the meshes
 * hit, nearest first, one row per object. Hidden objects are skipped unless `all` (three.js
 * raycasts do not check visibility; the LRU keeps hidden floors mounted).
 */
export function pick(at: PickAt) {
  const { scene, camera, gl } = officeState();
  let ndc: [number, number];
  if ("ndc" in at) ndc = at.ndc;
  else {
    const r = gl.domElement.getBoundingClientRect();
    if (at.x < r.left || at.x > r.right || at.y < r.top || at.y > r.bottom) throw new Error(`(${at.x}, ${at.y}) is outside the office canvas (${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}).`);
    ndc = ndcOf(at.x, at.y, r);
  }
  scene.updateMatrixWorld();
  const ray = new Raycaster();
  ray.setFromCamera(new Vector2(...ndc), camera);
  const meshes: Object3D[] = [];
  if (at.all) scene.traverse((o) => void (isMesh(o) && meshes.push(o)));
  else scene.traverseVisible((o) => void (isMesh(o) && meshes.push(o)));
  const raw = ray.intersectObjects(meshes, false);
  const seen = new Set<Object3D>();
  const limit = Math.min(Math.max(Math.floor(at.limit ?? 5), 1), 50);
  const blockers = interiorBlockers();
  const hits = [];
  for (const h of raw) {
    if (seen.has(h.object) || hits.length >= limit) continue;
    seen.add(h.object);
    const ms = materialsOf(h.object);
    const faceMat = Array.isArray((h.object as Mesh).material) && h.face ? ms[h.face.materialIndex] : ms[0];
    const normal = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).toArray() : null;
    hits.push({
      distance: round(h.distance, 3),
      point: r3(h.point.toArray()),
      ...(normal ? { normal: normal.map((n) => round(n, 3)) } : {}),
      ...(h.instanceId !== undefined ? { instanceId: h.instanceId } : {}),
      ...(faceMat ? { hitMaterial: materialName(faceMat) } : {}),
      ...describe(h.object, { blockers }),
    });
  }
  return toPlain({ ndc: ndc.map((n) => round(n, 4)), camera: r3(camera.position.toArray()), hits: hits.length, objects: hits }, { items: 60, bytes: 100_000, depth: 10 });
}

const frustum = new Frustum();
const pv = new Matrix4();

/** A frustum test against the office camera, set up once per call site. */
export function cameraFrustum(): (o: Object3D) => boolean | null {
  const { camera } = officeState();
  camera.updateMatrixWorld();
  pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(pv);
  return (o) => {
    try {
      return frustum.intersectsObject(o);
    } catch {
      return null;
    }
  };
}
