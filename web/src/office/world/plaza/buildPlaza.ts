// Builds the HQ plaza from its layout (layout.ts) into the HQ's geometry: solid parts into the
// tower's kit and mesher (one mesh, one collider, no extra draw call), lit parts and water into
// their own meshes, plants into the kit's plant list. Called from buildSite in Buildings.tsx.

import type { BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type Frame, Kit, type Mesher } from "../towerKit";
import { bench, hedgePlanter, treePlanter } from "../towerParts";
import { DISC_Y, type PlazaLayout } from "./layout";
import {
  atAll,
  bedKerb,
  bikeRack,
  bin,
  bollardLight,
  flagPole,
  flowerPlanter,
  fountain,
  monument,
  petalTint,
  PLAZA_COL,
  plazaLamp,
  pot,
  roundPlanter,
  uplight,
  wayfinding,
} from "./parts";

export type PlazaMeshes = { glow: BufferGeometry | null; water: BufferGeometry | null };

const merged = (parts: BufferGeometry[]) => (parts.length ? (mergeGeometries(parts) as BufferGeometry) : null);

export function buildPlaza(layout: PlazaLayout, f: Frame, k: Kit, solid: Mesher): PlazaMeshes {
  const g = new Kit(f);
  const w = new Kit(f);
  const flags = [PLAZA_COL.flagPurple, PLAZA_COL.flagWhite, PLAZA_COL.flagBlue];
  for (const it of layout.items) {
    const { x, y, z, ry } = it;
    const at = (build: () => void) => atAll([k, g, w], x, y, z, ry, build);
    switch (it.kind) {
      case "bench":
        at(() => bench(k));
        break;
      case "hedgePlanter":
        at(() => hedgePlanter(k, it.hx * 2, it.hz * 2, it.variant === 1));
        break;
      case "pot":
        at(() => pot(k, it.variant === 0 ? 1 : 0.85));
        break;
      case "treePlanter":
        at(() => treePlanter(k));
        break;
      case "roundPlanter":
        at(() => roundPlanter(k));
        break;
      case "flowerPlanter":
        at(() => flowerPlanter(k, (i) => petalTint(i + Math.round(x))));
        break;
      case "uplight":
        at(() => uplight(k, g));
        break;
      case "flag":
        at(() => flagPole(k, flags[it.variant % flags.length], Math.sign(x) || 1));
        break;
      case "bin":
        at(() => bin(k));
        break;
      case "bikeRack":
        at(() => bikeRack(k, 5));
        break;
      case "bollardLight":
        at(() => bollardLight(k, g));
        break;
      case "lamp":
        at(() => plazaLamp(k, g));
        break;
      case "wayfinding":
        at(() => wayfinding(k, g));
        break;
      case "monument":
        at(() => monument(k, g));
        break;
      case "fountain":
        fountain(k, w, solid, f, x, y, z);
        break;
    }
  }
  for (const bed of layout.beds) bedKerb(k, solid, f, bed, DISC_Y);
  for (const p of layout.plants) k.plant(p.kind, p.x, p.y, p.z, p.s, p.sy, p.s, p.ry, p.kind === "bloom" ? petalTint(p.petal) : [1, 1, 1]);
  return { glow: merged(g.lights), water: merged(w.solid) };
}
