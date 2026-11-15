// Impostor lifecycle: one entry per model, baked one step (one row of views) per frame, so no
// bake makes a long frame, rebaked after a Theme_Switch with the old atlas kept until the new one is ready, then
// swapped in one frame (Requirement 7.6). A model whose bake failed keeps drawing LOD1 beyond the
// LOD2 distance (`ready` stays false).

import { Color, type ShaderMaterial, type WebGLRenderer } from "three";
import { themeStore } from "../../interior/themeStore";
import { registerTexture, unregisterTexture } from "../../perf/renderStats";
import type { LodPart } from "../cull/registry";
import { SUN_DIRECTION } from "../atmosphere";
import { HEMI_LIGHT, SUN_LIGHT } from "../shadows/sun";
import { type BakeOptions, bakeImpostorSteps, DEFAULT_BAKE, type ImpostorAtlas } from "./bakeImpostor";
import { createImpostorMaterial, impostorPart, useAtlas } from "./ImpostorMesh";

type Entry = {
  parts: LodPart[];
  material: ShaderMaterial;
  atlas: ImpostorAtlas | null;
  failed: boolean;
  opts: BakeOptions;
  /** The bake in progress, stepped once per frame. */
  steps: Generator<void, ImpostorAtlas> | null;
};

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
  const entry: Entry = { parts, material, atlas: null, failed: false, opts: { ...DEFAULT_BAKE, ...opts }, steps: null };
  entries.add(entry);
  queue.push(entry);
  return {
    part: impostorPart(material),
    ready: () => entry.atlas !== null,
    dispose: () => {
      entries.delete(entry);
      entry.steps?.return(undefined as never);
      entry.steps = null;
      const i = queue.indexOf(entry);
      if (i >= 0) queue.splice(i, 1);
      if (entry.atlas) release(entry.atlas);
      material.dispose();
    },
  };
}

/**
 * Advances the bake at the head of the queue by one step (about 1 ms: one row of views). Call
 * once per frame. When a bake finishes, its atlas replaces the old one in the same frame.
 */
export function runImpostorBakes(gl: WebGLRenderer): void {
  const entry = queue[0];
  if (!entry) return;
  try {
    entry.steps ??= bakeImpostorSteps(gl, entry.parts, entry.opts);
    const r = entry.steps.next();
    if (!r.done) return;
    queue.shift();
    entry.steps = null;
    const old = entry.atlas;
    entry.atlas = r.value;
    useAtlas(entry.material, r.value);
    registerTexture(r.value.albedo.texture);
    registerTexture(r.value.normal.texture);
    if (old) release(old);
  } catch (err) {
    queue.shift();
    entry.steps = null;
    entry.failed = true;
    if (import.meta.env.DEV) console.warn("[impostors] bake failed; the model keeps LOD1 at a distance", err);
  }
}

function release(atlas: ImpostorAtlas) {
  unregisterTexture(atlas.albedo.texture);
  unregisterTexture(atlas.normal.texture);
  atlas.dispose();
}

/** Number of bakes still queued (0 once every impostor is current). */
export const pendingBakes = () => queue.length;

// A Theme_Switch rebakes every impostor (the outdoor materials may follow the Theme).
themeStore.subscribe(() => {
  entries.forEach((e) => {
    if (!queue.includes(e)) queue.push(e);
    else if (e.steps) {
      // Restart a bake that was under way with the old Theme.
      e.steps.return(undefined as never);
      e.steps = null;
    }
  });
});
