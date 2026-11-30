// perf.top: who draws the frame. For a few frames every draw of the office renderer is counted
// against the object that made it, by wrapping `gl.renderBufferDirect`: every draw three.js makes
// goes through it (the main pass, the shadow maps, cube cameras and probes, render targets). The
// numbers are the renderer's own counters (`gl.info.render`) read before and after each draw, so
// they match what perf.sample counts, instancing included.
//
// Passes: "shadow" is a draw with no scene (three's WebGLShadowMap passes null), "main" one with no
// render target bound, "other" the rest (probes, cube cameras, render-to-texture).
//
// The wrapper is removed when the count ends, and on any failure. Grouping and the top lists are
// done by the tool (tools/dev-mcp/src/perf/top.ts) from the per-object records returned here.

import { type BufferGeometry, type Camera, type InstancedMesh, type Material, type Object3D, type Scene, Vector3, type WebGLRenderer } from "three";
import { onOfficeFrame } from "./canvas";
import { round } from "./devMath";
import { cameraFrustum, instancesOf, materialName, namedParent, officeState, pathOf, shown, whereOf } from "./sceneInfo";

export type DrawCounts = { main: number; shadow: number; other: number };

/** One object's draws over the whole count (totals, not per frame). */
export type DrawRecord = {
  id: number;
  name: string;
  type: string;
  path: string;
  parent: string;
  materials: string[];
  geometry: string;
  instances: number;
  visible: boolean;
  frustumCulled: boolean;
  inFrustum: boolean | null;
  pos: [number, number, number];
  building: string;
  floor: number | null;
  calls: DrawCounts;
  tris: DrawCounts;
};

export type DrawTop = {
  frames: number;
  seconds: number;
  totals: { calls: DrawCounts; tris: DrawCounts };
  objects: DrawRecord[];
  /** Objects left out (the records keep the heaviest by calls and by triangles). */
  dropped: number;
  /** True when something else wrapped renderBufferDirect after us, so ours was left as a pass-through. */
  leftWrapped: boolean;
};

type Acc = { obj: Object3D; calls: [number, number, number]; tris: [number, number, number]; mats: Set<string> };
type RBD = WebGLRenderer["renderBufferDirect"];

const counts = (a: [number, number, number]): DrawCounts => ({ main: a[0], shadow: a[1], other: a[2] });

export function drawTop(opts: { seconds?: number; frames?: number; max?: number } = {}): Promise<DrawTop> {
  const { gl } = officeState();
  const wantFrames = opts.frames ? Math.min(Math.max(Math.floor(opts.frames), 1), 600) : Infinity;
  const secs = opts.frames ? 30 : Math.min(Math.max(Number(opts.seconds) || 2, 0.25), 30);
  const max = Math.min(Math.max(Math.floor(opts.max ?? 1500), 50), 5000);
  const accs = new Map<Object3D, Acc>();
  const totals = { calls: [0, 0, 0] as [number, number, number], tris: [0, 0, 0] as [number, number, number] };
  let recording = false;

  const orig: RBD = gl.renderBufferDirect;
  const wrapped: RBD = function (this: WebGLRenderer, camera: Camera, scene: Scene | null, geometry: BufferGeometry, material: Material, object: Object3D, group) {
    if (!recording) return orig.call(this, camera, scene as Scene, geometry, material, object, group);
    const info = gl.info.render;
    const c0 = info.calls;
    const t0 = info.triangles;
    orig.call(this, camera, scene as Scene, geometry, material, object, group);
    const pass = scene === null ? 1 : gl.getRenderTarget() === null ? 0 : 2;
    const dc = info.calls - c0;
    const dt = info.triangles - t0;
    totals.calls[pass] += dc;
    totals.tris[pass] += dt;
    let a = accs.get(object);
    if (!a) accs.set(object, (a = { obj: object, calls: [0, 0, 0], tris: [0, 0, 0], mats: new Set() }));
    a.calls[pass] += dc;
    a.tris[pass] += dt;
    // Shadow passes draw with depth materials; the object's own materials are the main pass's.
    if (pass !== 1 && a.mats.size < 6 && material) a.mats.add(materialName(material));
  } as RBD;

  return new Promise((resolve, reject) => {
    let frames = 0;
    let start = 0;
    let off: () => void = () => {};
    let leftWrapped = false;
    const stop = () => {
      recording = false;
      off();
      clearTimeout(watchdog);
      if (gl.renderBufferDirect === wrapped) gl.renderBufferDirect = orig;
      else leftWrapped = true; // someone wrapped ours; ours stays a pass-through (recording is off)
    };
    // A canvas that stops drawing (hidden page, frameloop "never") must not leave the wrapper on.
    const watchdog = setTimeout(() => {
      stop();
      reject(new Error(`perf.top: only ${frames} frames drew in ${Math.round(secs + 10)} s (is the office canvas drawing?).`));
    }, (secs + 10) * 1000);
    try {
      gl.renderBufferDirect = wrapped;
      off = onOfficeFrame(() => {
        // This runs before the frame's draws: everything between two calls is one frame.
        const now = performance.now();
        if (!recording) {
          recording = true;
          start = now;
          return;
        }
        frames++;
        if (frames < wantFrames && now - start < secs * 1000) return;
        stop();
        try {
          resolve(finish(frames, (now - start) / 1000));
        } catch (e) {
          reject(e);
        }
      });
    } catch (e) {
      stop();
      reject(e);
    }

    function finish(n: number, seconds: number): DrawTop {
      const inFrustum = cameraFrustum();
      const all = [...accs.values()];
      const sum = (a: [number, number, number]) => a[0] + a[1] + a[2];
      // Keep the heaviest by calls and by triangles, so neither top list loses an entry.
      const keep = new Set<Acc>([...all].sort((a, b) => sum(b.calls) - sum(a.calls)).slice(0, max));
      for (const a of [...all].sort((a, b) => sum(b.tris) - sum(a.tris)).slice(0, max)) keep.add(a);
      const objects: DrawRecord[] = [...keep].map(({ obj, calls, tris, mats }) => {
        obj.updateWorldMatrix(true, false);
        const geo = (obj as { geometry?: BufferGeometry }).geometry;
        // The centre of what it draws: merged meshes sit at the origin, so their own position says little.
        const c = centreOf(obj, geo);
        const where = whereOf(obj, c.y);
        return {
          id: obj.id,
          name: obj.name,
          type: obj.type,
          path: pathOf(obj),
          parent: namedParent(obj),
          materials: [...mats],
          geometry: geo ? geo.uuid.slice(0, 8) : "",
          instances: instancesOf(obj),
          visible: shown(obj),
          frustumCulled: obj.frustumCulled,
          inFrustum: obj.parent ? inFrustum(obj) : null,
          pos: [round(c.x), round(c.y), round(c.z)],
          building: where.building,
          floor: where.floor,
          calls: counts(calls),
          tris: counts(tris),
        };
      });
      return { frames: n, seconds: round(seconds, 2), totals: { calls: counts(totals.calls), tris: counts(totals.tris) }, objects, dropped: all.length - keep.size, leftWrapped };
    }
  });
}

/** World centre of an object's bounding sphere (an InstancedMesh's covers its instances), else its position. */
function centreOf(obj: Object3D, geo: BufferGeometry | undefined): Vector3 {
  const out = new Vector3();
  try {
    const inst = obj as InstancedMesh;
    if (inst.isInstancedMesh) {
      if (!inst.boundingSphere) inst.computeBoundingSphere();
      if (inst.boundingSphere) return out.copy(inst.boundingSphere.center).applyMatrix4(obj.matrixWorld);
    }
    if (geo) {
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      if (geo.boundingSphere) return out.copy(geo.boundingSphere.center).applyMatrix4(obj.matrixWorld);
    }
  } catch {
    // A geometry without positions: fall back to the object's origin.
  }
  return obj.getWorldPosition(out);
}
