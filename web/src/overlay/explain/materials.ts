// Materials for explainer parts: one shared standard material per key, never one per part, so a
// scene of 600 parts compiles one program and a colour change swaps a reference. Colours come from
// the brand tokens; greys are ink mixed toward white. No transmission, no emissive, no glow.

import { Color, MeshStandardMaterial } from "three";
import { brand } from "../../shared/brand";
import type { MaterialKey } from "./guards";

const mix = (t: number) => new Color(brand.ink).lerp(new Color(brand.white), t);

export const COLORS: Record<MaterialKey, Color> = {
  grey: mix(0.62),
  light: mix(0.86),
  dark: mix(0.28),
  lilac: new Color(brand.lilac),
  blue: new Color(brand.blue),
  lime: new Color(brand.lime),
  yellow: new Color(brand.yellow),
  ink: new Color(brand.ink),
};

const cache = new Map<MaterialKey, MeshStandardMaterial>();

export function materialFor(key: MaterialKey): MeshStandardMaterial {
  let m = cache.get(key);
  if (!m) {
    m = new MeshStandardMaterial({ color: COLORS[key], roughness: 0.7, metalness: 0 });
    cache.set(key, m);
  }
  return m;
}

/** Frees the shared materials (the card closed). */
export function disposeMaterials(): void {
  cache.forEach((m) => m.dispose());
  cache.clear();
}

export const materialCount = () => cache.size;
