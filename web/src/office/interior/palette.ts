// The one place that maps interior surface roles to brand tokens. Every colour is built from
// `brand` with lerp, scale and hue/lightness offsets, so a theme replaces the mapping here and
// nowhere else. No colour literals.

import { Color } from "three";
import { brand } from "../../shared/brand";
import type { Theme } from "./themes";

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
  | "fill"
  | "statusBusy"
  | "statusIdle"
  | "screenBackground"
  | "screenText"
  | "pumpkin"
  | "pumpkinStem"
  | "cobweb"
  | "cabinet"
  | "felt";

export type Palette = Record<SurfaceRole, Color>;

/** Fresh copies of the brand colours, so a role can be mixed without touching another. */
const tokens = () => ({
  pink: new Color(brand.pink),
  yellow: new Color(brand.yellow),
  white: new Color(brand.white),
  blue: new Color(brand.blue),
  purple: new Color(brand.purple),
});

/** The role mapping of a theme. Builds fresh colours each call; `paletteFor` memoises. */
export function buildPalette(theme: Theme): Palette {
  const t = tokens;
  // Orange is not a brand token: it sits between pink and yellow. Cobweb is a dimmed white.
  const pumpkin = () => t().pink.lerp(t().yellow, 0.62);
  const cobweb = () => t().white.multiplyScalar(0.8);
  if (theme === "halloween") {
    // A dark purple shell: the same hue as the brand purple, lower lightness.
    return {
      floor: t().purple.multiplyScalar(0.3),
      wall: t().purple.multiplyScalar(0.4),
      ceiling: t().purple.multiplyScalar(0.22),
      core: t().purple.multiplyScalar(0.12),
      mullion: t().purple.multiplyScalar(0.25),
      sill: t().purple.multiplyScalar(0.45),
      deskTop: t().white.lerp(t().yellow, 0.25).multiplyScalar(0.55),
      deskLeg: t().purple.multiplyScalar(0.25),
      chair: t().purple.lerp(t().blue, 0.3).multiplyScalar(0.6),
      monitor: t().purple.multiplyScalar(0.12),
      screen: t().blue.multiplyScalar(0.8),
      sofa: t().pink.lerp(t().purple, 0.4).multiplyScalar(0.6),
      counter: t().white.lerp(t().purple, 0.3).multiplyScalar(0.5),
      tableTop: t().white.lerp(t().yellow, 0.4).multiplyScalar(0.5),
      pot: t().purple.multiplyScalar(0.35),
      leaf: t().blue.lerp(t().yellow, 0.45).multiplyScalar(0.6),
      reception: t().purple.lerp(t().white, 0.15).multiplyScalar(0.6),
      doorLeaf: t().purple.multiplyScalar(0.5),
      liftTrim: pumpkin().multiplyScalar(0.9),
      fill: t().purple.lerp(t().white, 0.45),
      statusBusy: pumpkin(),
      statusIdle: t().blue.lerp(t().purple, 0.3),
      screenBackground: t().purple.multiplyScalar(0.08),
      screenText: t().white.lerp(t().yellow, 0.2),
      pumpkin: pumpkin(),
      pumpkinStem: t().blue.lerp(t().yellow, 0.45).multiplyScalar(0.5),
      cobweb: cobweb(),
      cabinet: t().purple.lerp(t().pink, 0.25).multiplyScalar(0.45),
      felt: t().blue.lerp(t().purple, 0.4).multiplyScalar(0.5),
    };
  }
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
    statusBusy: t().pink,
    statusIdle: t().blue,
    screenBackground: t().purple.multiplyScalar(0.2),
    screenText: t().white,
    pumpkin: pumpkin(),
    pumpkinStem: t().blue.lerp(t().yellow, 0.45).multiplyScalar(0.5),
    cobweb: cobweb(),
    cabinet: t().purple.lerp(t().pink, 0.25).multiplyScalar(0.6),
    felt: t().blue.lerp(t().purple, 0.4).multiplyScalar(0.7),
  };
}

/** The default theme's mapping. */
export const defaultPalette = (): Palette => buildPalette("default");

const cache = new Map<Theme, Palette>();

/** The palette of a theme, built on first use and kept. Treat it as read-only. */
export function paletteFor(theme: Theme): Palette {
  let p = cache.get(theme);
  if (!p) {
    p = buildPalette(theme);
    cache.set(theme, p);
  }
  return p;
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

/** Makes the live palette follow a theme. Geometry built earlier keeps its colours. */
export const applyTheme = (theme: Theme): void => setPalette(paletteFor(theme));
