// The one place that maps interior surface roles to colours. Everything else asks for a role.
//
// The office is a restrained modern office, as in an architect's render: off-white walls
// and ceiling, warm oak, black metal (frames, legs, mullions), and one accent colour per kind of
// room, painted on a single feature wall (featureWalls.ts): deep sage green in the meeting rooms,
// terracotta in the kitchens, slate blue behind the lobby reception. Brand colours stay for the
// status lights and the screens.

import { currentBuilding, lookKey } from "./building";
import { Color } from "three";
import { brand } from "../../shared/brand";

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

/** The role mapping. Builds fresh colours each call; `paletteFor` memoises. */
export function buildPalette(): Palette {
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

const cache = new Map<string, Palette>();

/**
 * The look's colours over the palette (a department's tower, see building.ts): each role it names
 * gets a new colour; unknown roles and bad values are left out. The HQ has no look.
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
 * The palette, built on first use and kept. Treat it as read-only. In a department's tower it is
 * the palette with the department's colours over it, cached under its own key (`lookKey`), so the
 * HQ's palette is never touched.
 */
export function paletteFor(): Palette {
  const key = lookKey();
  let p = cache.get(key);
  if (!p) {
    const look = currentBuilding().look;
    p = look ? withLook(buildPalette(), look.palette) : buildPalette();
    cache.set(key, p);
  }
  return p;
}

/** The live palette. Read it when building geometry; `setPalette` swaps the whole mapping. */
export const Palette: Palette = buildPalette();

/** Replaces some or all roles. Geometry built earlier keeps its colours. */
export function setPalette(spec: Partial<Record<SurfaceRole, Color>>): void {
  for (const role of Object.keys(spec) as SurfaceRole[]) {
    const c = spec[role];
    if (c) Palette[role].copy(c);
  }
}
