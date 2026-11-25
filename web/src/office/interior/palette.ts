// The one place that maps interior surface roles to colours. Everything else asks for a role.
//
// The default theme is a restrained modern office, as in an architect's render: off-white walls
// and ceiling, warm oak, black metal (frames, legs, mullions), and one accent colour per kind of
// room, painted on a single feature wall (featureWalls.ts): deep sage green in the meeting rooms,
// terracotta in the kitchens, slate blue behind the lobby reception. Brand colours stay for the
// status lights and the screens. The Halloween theme takes the same roles into a dark purple shell
// lit by pumpkin orange.

import { currentBuilding, lookKey } from "./building";
import { Color } from "three";
import { brand } from "../../shared/brand";
import type { Theme } from "./themes";

export type SurfaceRole =
  | "floor"
  | "floorStone"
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
  | "sofaAlt"
  | "counter"
  | "tableTop"
  | "pot"
  | "plantPot"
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
  | "felt"
  | "rug"
  | "rugAlt"
  | "wood"
  | "metal"
  | "lamp"
  | "booth"
  | "book"
  | "glass"
  | "panelDark"
  | "bronze"
  | "frost"
  | "accentMeeting"
  | "accentKitchen"
  | "accentLobby"
  | "screenOff"
  // The Game Room's pieces (furnitureKit.ts): the chess board's squares, the dartboard's sisal,
  // the bowling lane's woods, markings, gutters and pit curtain, and the rack balls.
  | "chessLight"
  | "chessDark"
  | "dartBlack"
  | "dartCream"
  | "dartRed"
  | "dartGreen"
  | "laneMaple"
  | "lanePine"
  | "laneDeck"
  | "laneMark"
  | "laneGutter"
  | "curtain"
  | "ballPurple"
  | "ballBlue"
  | "ballLime"
  | "ballYellow"
  | "ballLilac"
  // The Game Room's LED strips (gutter edges, kickbacks, arcade trim).
  | "neon";

export type Palette = Record<SurfaceRole, Color>;

const hex = (h: string) => new Color(h);
const mix = (a: string, b: string, t: number) => new Color(a).lerp(new Color(b), t);

/** The role mapping of a theme. Builds fresh colours each call; `paletteFor` memoises. */
export function buildPalette(theme: Theme): Palette {
  // Orange is not a brand token (the palette has no red). Cobweb is a dimmed white.
  const pumpkin = () => new Color("#ff8a1f");
  const cobweb = () => new Color(brand.white).multiplyScalar(0.8);
  if (theme === "halloween") {
    // Near-black aubergine: the brand purple's hue, very dark and quiet, so the pumpkins and the
    // warm lamps carry the mood.
    const dusk = (k: number) => new Color(brand.purple).lerp(new Color("#1a1620"), 0.82).multiplyScalar(k);
    const purple = (k: number) => new Color(brand.purple).multiplyScalar(k);
    return {
      floor: dusk(0.9),
      floorStone: dusk(1.15),
      wall: dusk(1.4),
      ceiling: dusk(0.7),
      core: dusk(1.0),
      mullion: hex("#1a1420"),
      sill: purple(0.3),
      deskTop: hex("#3b2a22"),
      deskLeg: hex("#141118"),
      chair: hex("#231a2e"),
      monitor: hex("#0d0b10"),
      screen: mix(brand.purple, brand.white, 0.15),
      sofa: hex("#4a1630"),
      sofaAlt: hex("#2a1640"),
      counter: hex("#2d2433"),
      tableTop: hex("#46332a"),
      pot: hex("#1e1a22"),
      plantPot: hex("#2b2433"), // the plant urns: dark glaze
      leaf: hex("#2f3a1c"),
      reception: hex("#2b1d18"),
      doorLeaf: hex("#2a2530"),
      liftTrim: pumpkin().multiplyScalar(0.9),
      fill: mix(brand.purple, brand.white, 0.55),
      statusBusy: pumpkin(),
      statusIdle: mix(brand.blue, brand.purple, 0.3),
      screenBackground: purple(0.08),
      screenText: mix(brand.white, brand.yellow, 0.2),
      pumpkin: pumpkin(),
      pumpkinStem: hex("#3d4a1e"),
      cobweb: cobweb(),
      cabinet: hex("#2a1e1a"),
      felt: hex("#1f3a2a"),
      rug: hex("#3a1030"),
      rugAlt: pumpkin().multiplyScalar(0.35),
      wood: hex("#33241c"),
      metal: hex("#2a2730"),
      lamp: pumpkin().lerp(new Color(brand.yellow), 0.3),
      booth: hex("#2a1a38"),
      book: hex("#5a2a20"),
      glass: mix(brand.purple, brand.white, 0.4),
      panelDark: hex("#120e16"),
      bronze: pumpkin().multiplyScalar(0.45),
      frost: mix(brand.purple, brand.white, 0.25),
      // The new layouts' feature walls and displays, in the theme's existing colours.
      accentMeeting: hex("#3a1030"),
      accentKitchen: pumpkin().multiplyScalar(0.35),
      accentLobby: dusk(1.0),
      screenOff: hex("#0d0b10"),
      // The Game Room, dimmed into the dark shell: the woods smoked, the brand balls kept.
      chessLight: hex("#6a5d4e"),
      chessDark: hex("#24170f"),
      dartBlack: hex("#141216"),
      dartCream: hex("#6e624f"),
      dartRed: pumpkin().multiplyScalar(0.55),
      dartGreen: hex("#1f3a2a"),
      laneMaple: hex("#6a5038"),
      lanePine: hex("#634830"),
      laneDeck: hex("#7a6148"),
      laneMark: hex("#120e10"),
      laneGutter: hex("#141118"),
      curtain: hex("#0b090d"),
      ballPurple: purple(0.75),
      ballBlue: new Color(brand.blue).multiplyScalar(0.6),
      ballLime: new Color(brand.lime).multiplyScalar(0.5),
      ballYellow: pumpkin().multiplyScalar(0.8),
      ballLilac: new Color(brand.lilac).multiplyScalar(0.55),
      neon: pumpkin(),
    };
  }
  return {
    floor: hex("#938e87"), // warm grey carpet tiles
    floorStone: hex("#e2ddd3"), // pale limestone
    wall: hex("#ece8e1"), // off-white plaster
    ceiling: hex("#f5f3ef"),
    core: hex("#e7e2d9"), // plaster on the Core
    mullion: hex("#1f2023"), // black metal frames
    sill: hex("#d9d3c8"),
    deskTop: hex("#d2b48c"), // light oak
    deskLeg: hex("#1d1e21"), // black powder-coat
    chair: hex("#2c2d31"),
    monitor: hex("#16171a"),
    screen: mix(brand.blue, brand.white, 0.15),
    sofa: hex("#4a4744"), // warm charcoal: the lounges' dark element
    sofaAlt: hex("#cbbca4"), // oatmeal
    counter: hex("#f1eee8"),
    tableTop: hex("#c8a578"),
    pot: hex("#2a2b2e"), // black planters
    plantPot: hex("#ebe7e0"), // the plant urns: matte warm-white ceramic
    leaf: hex("#4f7a3a"),
    reception: hex("#6b4c36"), // walnut
    doorLeaf: hex("#a7abb0"), // brushed steel
    liftTrim: hex("#c6a15b"), // brass
    fill: hex("#fff6ea"),
    statusBusy: new Color(brand.purple),
    statusIdle: new Color(brand.blue),
    screenBackground: hex("#17141f"),
    screenText: new Color(brand.white),
    pumpkin: pumpkin(),
    pumpkinStem: hex("#3d4a1e"),
    cobweb: cobweb(),
    cabinet: hex("#8b6a4a"),
    felt: hex("#2f6b4f"),
    rug: hex("#81786d"), // greige wool: darker than the light oak, lighter than the smoked
    rugAlt: hex("#5d6670"), // slate
    wood: hex("#a57c55"),
    metal: hex("#1f2023"),
    lamp: hex("#fffaf0"),
    booth: hex("#5d7265"), // sage felt: the focus pods' upholstery
    book: hex("#8a5a4a"),
    glass: hex("#d7e8ee"),
    panelDark: hex("#2a2622"), // charcoal felt behind the slats, the door recess
    bronze: hex("#6e5a44"), // dark bronze portal frames
    frost: hex("#f4f6f6"), // frosted manifestation on the glass
    accentMeeting: hex("#45604f"), // deep sage green
    accentKitchen: hex("#a46e5a"), // terracotta
    accentLobby: hex("#4e6273"), // slate blue
    screenOff: hex("#0c0d10"),
    // The Game Room.
    chessLight: hex("#ece0c6"), // cream maple squares
    chessDark: hex("#3d2517"), // walnut squares
    dartBlack: hex("#1d1c1f"),
    dartCream: hex("#e6d7b8"), // natural sisal
    dartRed: hex("#b5352c"),
    dartGreen: hex("#2d7a4e"),
    laneMaple: hex("#d8c4a0"), // hard maple heads, under the gloss
    lanePine: hex("#cfb48b"), // the pine middle of the lane, a touch warmer
    laneDeck: hex("#e4d5b8"), // the pale maple pin deck
    laneMark: hex("#2a2320"), // dots, arrows, the foul line
    laneGutter: hex("#2b2c31"),
    curtain: hex("#141316"),
    ballPurple: new Color(brand.purple),
    ballBlue: new Color(brand.blue),
    ballLime: new Color(brand.lime),
    ballYellow: new Color(brand.yellow),
    ballLilac: new Color(brand.lilac),
    neon: hex("#5fe3ff"), // cool cyan LED
  };
}

/** The default theme's mapping. */
export const defaultPalette = (): Palette => buildPalette("default");

const cache = new Map<string, Palette>();

/**
 * The look's colours over a theme's palette (a department's tower, see building.ts): each role it
 * names gets a new colour; unknown roles and bad values are left out. The HQ has no look.
 */
export function withLook(p: Palette, overrides: Readonly<Record<string, string>>): Palette {
  const out = { ...p };
  for (const [role, hexValue] of Object.entries(overrides)) {
    if (!(role in out) || !/^#[0-9a-f]{6}$/i.test(hexValue)) continue;
    out[role as SurfaceRole] = new Color(hexValue);
  }
  return out;
}

/**
 * A department tower's floors are lit live (they have no bake: see building.ts). Under live light
 * the Halloween shell's purple dusk turns a strong dark blue, so a tower's ceiling, walls and Core
 * are a warm charcoal instead (the pumpkins and the orange light strips carry the mood); the
 * default theme needs nothing.
 */
function towerBase(p: Palette, theme: Theme): Palette {
  if (theme !== "halloween") return p;
  return { ...p, ceiling: hex("#1e1a1b"), wall: hex("#2c2526"), core: hex("#332a2a"), sill: hex("#2a2022") };
}

/**
 * The palette of a theme, built on first use and kept. Treat it as read-only. In a department's
 * tower it is the theme's palette with the department's colours over it, cached under its own key
 * (`lookKey`), so the HQ's palette is never touched.
 */
export function paletteFor(theme: Theme): Palette {
  const key = lookKey(theme);
  let p = cache.get(key);
  if (!p) {
    const look = currentBuilding().look;
    p = look ? withLook(towerBase(buildPalette(theme), theme), theme === "halloween" ? look.halloween : look.palette) : buildPalette(theme);
    cache.set(key, p);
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
