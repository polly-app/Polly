// Impostor lifecycle: one entry per model, baked one model per frame (so no bake makes a long
// frame), rebaked after a Theme_Switch with the old atlas kept until the new one is ready, then
// swapped in one frame (Requirement 7.6). A model whose bake failed keeps drawing LOD1 beyond the
// LOD2 distance (`ready` stays false).

import { Color, type ShaderMaterial, type WebGLRenderer } from "three";
import { themeStore } from "../../interior/themeStore";
import type { LodPart } from "../cull/registry";
import { SUN_DIRECTION } from "../atmosphere";
import { HEMI_LIGHT, SUN_LIGHT } from "../shadows/sun";
import { type BakeOptions, bakeImpostor, DEFAULT_BAKE, type ImpostorAtlas } from "./bakeImpostor";
import { createImpostorMaterial, impostorPart, useAtlas } from "./ImpostorMesh";

type Entry = { parts: LodPart[]; material: ShaderMaterial; atlas: ImpostorAtlas | null; failed: boolean; opts: BakeOptions };

const entries = new Set<Entry>();
const queue: Entry[] = [];

export type Impostor = { part: LodPart; ready: () => boolean; dispose: () => void };

/**
 * Calibration against LOD1 at the same distance (overview screenshots, mean colour of tree
 * regions within about 2 levels of 255): the real canopy shades itself in the static shadow map
 * and occludes its own sky light, which the baked normals cannot see, so impostors take 45 % of
 * the sun and 90 % of the sky.
 */
const SUN_VISIBILITY = 0.85;
const SKY_VISIBILITY = 1.0;

/** Creates the impostor of a model from its LOD0 parts and queues its bake. */
export function createImpostor(parts: LodPart[], opts: Partial<BakeOptions> & { sunVisibility?: number } = {}): Impostor {
  const material = createImpostorMaterial({
    sunDir: SUN_DIRECTION,
    sun: new Color(SUN_LIGHT.color).multiplyScalar(SUN_LIGHT.intensity),
    sky: new Color(HEMI_LIGHT.sky).multiplyScalar(HEMI_LIGHT.intensity * SKY_VISIBILITY),
    ground: new Color(HEMI_LIGHT.ground).multiplyScalar(HEMI_LIGHT.intensity * SKY_VISIBILITY),
    sunVisibility: opts.sunVisibility ?? SUN_VISIBILITY,
  });
  const entry: Entry = { parts, material, atlas: null, failed: false, opts: { ...DEFAULT_BAKE, ...opts } };
  entries.add(entry);
  queue.push(entry);
  return {
    part: impostorPart(material),
    ready: () => entry.atlas !== null,
    dispose: () => {
      entries.delete(entry);
      const i = queue.indexOf(entry);
      if (i >= 0) queue.splice(i, 1);
      entry.atlas?.dispose();
      material.dispose();
    },
  };
}

/** Bakes at most one queued model. Call once per frame. */
export function runImpostorBakes(gl: WebGLRenderer): void {
  const entry = queue.shift();
  if (!entry) return;
  try {
    const atlas = bakeImpostor(gl, entry.parts, entry.opts);
    const old = entry.atlas;
    entry.atlas = atlas;
    useAtlas(entry.material, atlas);
    old?.dispose();
  } catch (err) {
    entry.failed = true;
    if (import.meta.env.DEV) console.warn("[impostors] bake failed; the model keeps LOD1 at a distance", err);
  }
}

/** Number of bakes still queued (0 once every impostor is current). */
export const pendingBakes = () => queue.length;

// A Theme_Switch rebakes every impostor (the outdoor materials may follow the Theme).
themeStore.subscribe(() => {
  entries.forEach((e) => {
    if (!queue.includes(e)) queue.push(e);
  });
});
