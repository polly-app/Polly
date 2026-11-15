// The one place that maps interior surface roles to brand tokens. Every colour is built from
// `brand` with lerp, scale and hue/lightness offsets, so a later theme replaces the mapping here
// and nowhere else. No colour literals.

import { Color } from "three";
import { brand } from "../../shared/brand";

export type SurfaceRole =
  | "floor"
  | "wall"
  | "ceiling"
  | "core"
  | "mullion"
  | "sill"
  | "deskTop"
  | "deskLeg"
  | "chair"
  | "monitor"
  | "screen"
  | "sofa"
  | "counter"
  | "tableTop"
  | "pot"
  | "leaf"
  | "reception"
  | "doorLeaf"
  | "liftTrim"
  | "fill";

export type Palette = Record<SurfaceRole, Color>;

/** Fresh copies of the brand colours, so a role can be mixed without touching another. */
const tokens = () => ({
  pink: new Color(brand.pink),
  yellow: new Color(brand.yellow),
  white: new Color(brand.white),
  blue: new Color(brand.blue),
  purple: new Color(brand.purple),
});

export function defaultPalette(): Palette {
  const t = tokens;
  return {
    floor: t().white.lerp(t().purple, 0.06),
    wall: t().white.lerp(t().purple, 0.03),
    ceiling: t().white,
    core: t().purple.multiplyScalar(0.35),
    mullion: t().purple.multiplyScalar(0.5),
    sill: t().white.lerp(t().purple, 0.15),
    deskTop: t().white.lerp(t().yellow, 0.25),
    deskLeg: t().purple.multiplyScalar(0.4),
    chair: t().purple.lerp(t().blue, 0.3),
    monitor: t().purple.multiplyScalar(0.2),
    screen: t().blue,
    sofa: t().pink.lerp(t().white, 0.35),
    counter: t().white.lerp(t().blue, 0.2),
    tableTop: t().white.lerp(t().yellow, 0.4),
    pot: t().purple.multiplyScalar(0.55),
    leaf: t().blue.lerp(t().yellow, 0.45),
    reception: t().purple.lerp(t().white, 0.25),
    doorLeaf: t().white.lerp(t().purple, 0.2),
    liftTrim: t().yellow.lerp(t().white, 0.2),
    fill: t().white.lerp(t().blue, 0.25),
  };
}

/** The live palette. Read it when building geometry; `setPalette` swaps the whole mapping. */
export const Palette: Palette = defaultPalette();

/** Replaces some or all roles (for example for a later theme). Geometry built earlier keeps its colours. */
export function setPalette(spec: Partial<Record<SurfaceRole, Color>>): void {
  for (const role of Object.keys(spec) as SurfaceRole[]) {
    const c = spec[role];
    if (c) Palette[role].copy(c);
  }
}
