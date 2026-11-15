// Development panel for the HQ interior. Loaded only in development (`OfficeScene` lazy-imports
// it behind `import.meta.env.DEV`), so a production build contains none of it.
//
// Controls: the layout seed (not persisted), the demo agents (add, remove, flip a status), the
// Amenity setting and the Theme. `window.__interior.counts()` reports the GPU resources, to check
// that mounting floors and switching themes does not leak.

import { type ChangeEvent, useEffect, useState } from "react";
import type { Material } from "three";
import { useAmenity, amenityStore } from "./amenityStore";
import { devRenderer } from "./devRenderer";
import { interiorStore, useInterior } from "./interiorStore";
import { rosterStore, useRoster } from "./roster";
import { SEED_MAX, SEED_MIN } from "./seed";
import { themeStore, useTheme } from "./themeStore";
import type { Theme } from "./themes";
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

export default function DevPanel() {
  const { seed } = useInterior();
  const roster = useRoster();
  const amenity = useAmenity();
  const theme = useTheme();
  const [shown, setShown] = useState<InteriorCounts | null>(null);

  useEffect(() => {
    const w = window as unknown as { __interior?: unknown };
    w.__interior = { counts, store: interiorStore };
    return () => {
      delete w.__interior;
    };
  }, []);

  return (
    <details className="dev-panel" open>
      <summary>Interior (dev)</summary>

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
        <span>Amenity floor</span>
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
