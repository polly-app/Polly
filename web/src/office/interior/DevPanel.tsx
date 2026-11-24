// Development panel for the HQ interior. Loaded only in development (`OfficeScene` lazy-imports
// it behind `import.meta.env.DEV`), so a production build contains none of it.
//
// Controls: the layout seed (not persisted), the demo agents (add, remove, flip a status), the
// Amenity setting and the Theme. `window.__interior.counts()` reports the GPU resources, to check
// that mounting floors and switching themes does not leak.

import { type ChangeEvent, useEffect, useState } from "react";
import { type Material, type PerspectiveCamera, Vector3 } from "three";
import { floorY } from "./dimensions";
import { measuredBounds } from "./modelKit";
import { playerControl } from "../explore/Explorer";
import { useAmenity, amenityStore } from "./amenityStore";
import { useDeskState } from "./deskStore";
import { frameLot, localToWorld, localYawToWorld } from "./hqFrame";
import { devRenderer } from "./devRenderer";
import { interiorStore, useInterior } from "./interiorStore";
import { rosterStore, useRoster } from "./roster";
import { SEED_MAX, SEED_MIN } from "./seed";
import { themeStore, useTheme } from "./themeStore";
import type { Theme } from "./themes";
import "../ui/puffy.css";
import "./devpanel.css";

const THEMES: readonly Theme[] = ["default", "halloween"];

export type InteriorCounts = {
  /** `renderer.info.memory`: geometries and textures on the GPU. */
  geometries: number;
  textures: number;
  /** Compiled shader programs. */
  programs: number;
  /** Distinct materials and geometries reachable from the scene. `renderer.info` does not count materials. */
  sceneMaterials: number;
  sceneGeometries: number;
};

/** Counts the GPU resources now. Returns zeros before the renderer is known. */
export function counts(): InteriorCounts {
  const { gl, scene } = devRenderer;
  const materials = new Set<Material>();
  const geometries = new Set<unknown>();
  scene?.traverse((o) => {
    const mesh = o as unknown as { material?: Material | Material[]; geometry?: unknown };
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (Array.isArray(mesh.material)) mesh.material.forEach((m) => materials.add(m));
    else if (mesh.material) materials.add(mesh.material);
  });
  return {
    geometries: gl?.info.memory.geometries ?? 0,
    textures: gl?.info.memory.textures ?? 0,
    programs: gl?.info.programs?.length ?? 0,
    sceneMaterials: materials.size,
    sceneGeometries: geometries.size,
  };
}

/** The Visual_Bounds measured so far (floors visited), as source text for `visualBounds.ts`. */
export function dumpBounds(): string {
  return [...measuredBounds].map(([type, b]) => `  ${type}: { minX: ${b.minX}, maxX: ${b.maxX}, minZ: ${b.minZ}, maxZ: ${b.maxZ}, h: ${b.h} },`).join("\n");
}

/** Draw calls and triangles of the last rendered frame. */
export function renderStats(): { calls: number; triangles: number; programs: number; interiorMeshes: number; interiorTriangles: number } {
  const info = devRenderer.gl?.info;
  // The interior's own share: visible meshes under its root (one draw call each, about) and their
  // triangles (instanced meshes count every instance).
  let meshes = 0;
  let tris = 0;
  const root = devRenderer.scene?.getObjectByName("hq-interior");
  root?.traverseVisible((o) => {
    const m = o as unknown as { isMesh?: boolean; geometry?: { index: { count: number } | null; getAttribute(n: string): { count: number } | undefined }; count?: number; isInstancedMesh?: boolean };
    if (!m.isMesh || !m.geometry) return;
    meshes += 1;
    const n = (m.geometry.index ? m.geometry.index.count : (m.geometry.getAttribute("position")?.count ?? 0)) / 3;
    tris += n * (m.isInstancedMesh ? (m.count ?? 1) : 1);
  });
  return { calls: info?.render.calls ?? 0, triangles: info?.render.triangles ?? 0, programs: info?.programs?.length ?? 0, interiorMeshes: meshes, interiorTriangles: Math.round(tris) };
}

type PhotoView = { x: number; y: number; z: number; tx: number; ty: number; tz: number; fov?: number };
let pinned: PhotoView | null = null;
let restore: (() => void) | null = null;

/**
 * Development: pins the camera at an HQ-local viewpoint (y in metres above the current floor),
 * looking at (tx, ty, tz), for repeatable screenshots. `null` releases it. The follow camera keeps
 * running underneath; the pin is applied when the renderer updates the camera's matrices.
 */
export function photo(view: PhotoView | null): void {
  pinned = view;
  const cam = devRenderer.camera as PerspectiveCamera | null;
  if (!cam) return;
  if (!view) {
    restore?.();
    restore = null;
    return;
  }
  if (restore) return;
  const original = cam.updateMatrixWorld.bind(cam);
  const fov0 = cam.fov;
  const at = new Vector3();
  cam.updateMatrixWorld = (force?: boolean) => {
    const v = pinned;
    if (v) {
      const base = floorY(interiorStore.get().level, frameLot().baseY);
      const [x, z] = localToWorld(v.x, v.z);
      const [tx, tz] = localToWorld(v.tx, v.tz);
      cam.position.set(x, base + v.y, z);
      cam.lookAt(at.set(tx, base + v.ty, tz));
      if (v.fov && cam.fov !== v.fov) {
        cam.fov = v.fov;
        cam.updateProjectionMatrix();
      }
    }
    original(force);
  };
  restore = () => {
    cam.updateMatrixWorld = original;
    cam.fov = fov0;
    cam.updateProjectionMatrix();
  };
}

/** Puts the player on the plaza in front of the HQ and walks them in through the doors. */
export function walkIn(): void {
  if (interiorStore.get().active) return;
  const facing = localYawToWorld(Math.PI);
  const [ox, oz] = localToWorld(0, 22);
  const [ix, iz] = localToWorld(0, 14.5);
  playerControl.place = { x: ox, z: oz, yaw: facing };
  window.setTimeout(() => (playerControl.glide = { x: ix, z: iz, yaw: facing, duration: 1.6 }), 120);
}

/** Walks in if needed, then rides the lift to `level`. */
export function goTo(level: number): void {
  if (interiorStore.get().active) {
    interiorStore.startRide(level);
    return;
  }
  walkIn();
  const started = performance.now();
  const wait = () => {
    if (interiorStore.get().active) interiorStore.startRide(level);
    else if (performance.now() - started < 5000) window.setTimeout(wait, 100);
  };
  window.setTimeout(wait, 200);
}

export default function DevPanel() {
  const { seed } = useInterior();
  const roster = useRoster();
  const desks = useDeskState();
  const unseated = roster.filter((a) => desks.assignment[a.id] === undefined).length;
  const amenity = useAmenity();
  const theme = useTheme();
  const [shown, setShown] = useState<InteriorCounts | null>(null);

  useEffect(() => {
    const w = window as unknown as { __interior?: unknown };
    w.__interior = { counts, store: interiorStore, walkIn, goTo, player: playerControl, photo, renderStats, theme: themeStore, dumpBounds };
    return () => {
      delete w.__interior;
    };
  }, []);

  return (
    <details className="dev-panel pf" open data-theme={theme}>
      <summary>Interior (dev)</summary>

      <div className="dev-row">
        <button type="button" onClick={walkIn}>
          Walk in
        </button>
        {[1, 2, 27, 28].map((l) => (
          <button key={l} type="button" onClick={() => goTo(l)}>
            {l === 27 ? "CEO" : l === 28 ? "Meeting" : `Floor ${l}`}
          </button>
        ))}
      </div>

      <label className="dev-row">
        <span>Seed {seed}</span>
        <input
          type="range"
          min={SEED_MIN}
          max={SEED_MAX}
          step={1}
          value={seed}
          onChange={(e: ChangeEvent<HTMLInputElement>) => interiorStore.setSeed(Number(e.target.value))}
        />
      </label>

      <label className="dev-row">
        <input type="checkbox" checked={amenity} onChange={(e) => amenityStore.set(e.target.checked)} />
        <span>Game Room floor</span>
      </label>

      <div className="dev-row" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => (
          <button key={t} type="button" role="radio" aria-checked={theme === t} onClick={() => themeStore.set(t)}>
            {t}
          </button>
        ))}
      </div>

      <div className="dev-row">
        <button type="button" onClick={() => rosterStore.add()}>
          Add agent
        </button>
        <button type="button" onClick={() => rosterStore.removeLast()}>
          Remove last
        </button>
      </div>
      {unseated > 0 && <p className="dev-note">Building full: {unseated} without a desk</p>}
      <ul className="dev-agents">
        {roster.map((a) => (
          <li key={a.id}>
            <span>
              {a.name} <small>{a.department}</small>
            </span>
            <button type="button" onClick={() => rosterStore.setStatus(a.id, a.status === "busy" ? "idle" : "busy")}>
              {a.status}
            </button>
          </li>
        ))}
      </ul>

      <div className="dev-row">
        <button type="button" onClick={() => setShown(counts())}>
          Count resources
        </button>
      </div>
      {shown && <pre className="dev-counts">{JSON.stringify(shown, null, 1)}</pre>}
    </details>
  );
}
