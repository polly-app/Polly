// What gets baked: the static shell of each bake type, with its lightmap UVs, and the lights the
// bake uses per theme. Pure (three only): the bake script builds exactly this in Node, the app
// builds it again at run time (the UVs are recomputed, never shipped), and the two must agree, which
// the manifest's `layoutKey` checks.
//
// Bake types: the lobby (level 0), the office floors (1 to 25 and 29 on, which share one shell:
// their furniture differs per floor and is not baked; FloorShade gives it contact shadows), the
// Amenity floor (26), the CEO office (27) and the Meeting floor (28). Only geometry that is the same on every floor of a type is
// baked: floor and ceiling caps, soffit, corner columns, the Core and its cladding, sills, the
// ceiling rafts and, on the lobby and the special floors (whose layouts are fixed), the painted
// feature walls and their displays. Furniture, partitions and the lift are not, nor the office
// floors' feature walls (they move with the seeded meeting rooms and kitchens).

import type { BufferGeometry } from "three";
import { HQ_SEED_DEFAULT } from "../dimensions";
import { baseFinish, type Finish } from "../floorZones";
import { layoutFor } from "../layouts";
import { paletteFor } from "../palette";
import { octagonPlate, sillGeometry } from "../shellGeometry";
import { columnGeometry, coreCladding, coreGeometry, featureGeometry, raftGeometry, soffitGeometry } from "../shellFinish";
import { clearHeight } from "../shell";
import { AMENITY_LEVEL, CEO_LEVEL, MEETING_LEVEL, plateFor } from "../specialFloors";
import type { Theme } from "../themes";
import type { FeatureFinish, FloorLayout } from "../types";
import { buildFixtures, type LightRole } from "./fixtures";
import { type PlaneMap, unwrap } from "./unwrap";

export type BakeType = "lobby" | "office" | "amenity" | "ceo" | "meeting";
export const BAKE_TYPES: readonly BakeType[] = ["lobby", "office", "amenity", "ceo", "meeting"];
export const BAKE_THEMES: readonly Theme[] = ["default", "halloween"];

export const bakeTypeFor = (level: number): BakeType =>
  level === 0 ? "lobby" : level === AMENITY_LEVEL ? "amenity" : level === CEO_LEVEL ? "ceo" : level === MEETING_LEVEL ? "meeting" : "office";
/** The level whose shell stands for its type (every office floor has the same shell). */
const LEVEL: Record<BakeType, number> = { lobby: 0, office: 1, amenity: AMENITY_LEVEL, ceo: CEO_LEVEL, meeting: MEETING_LEVEL };
/** Atlas size per type, in texels: about 4 to 5 cm per texel on every plate. */
export const ATLAS: Record<BakeType, [number, number]> = { lobby: [2048, 1024], office: [2048, 1024], amenity: [2048, 1024], ceo: [1536, 768], meeting: [2048, 1024] };

/** Must equal `LEAF_H` in Lift.tsx (a test checks): the Core cladding's door head. */
export const DOOR_TOP = 2.6;

/** The baked parts of a shell, by the material the app draws them with. */
export type PartId = "floor" | "ceiling" | "soffit" | "columns" | "core" | "cladSlats" | "cladDark" | "cladFrame" | "sills" | "raftSlats" | FeatureFinish;

/** The feature finishes, in the order their parts are baked. */
const FEATURES: readonly FeatureFinish[] = ["accentMeeting", "accentKitchen", "accentLobby", "display", "plaster", "slats"];

export type BakedPart = { id: PartId; geometry: BufferGeometry };
export type BakedShell = {
  type: BakeType;
  level: number;
  height: number;
  parts: BakedPart[];
  /** Floor mapping: anything lying on the floor takes its uv1 from it (zone patches). */
  floorMap: PlaneMap;
  fixtures: ReturnType<typeof buildFixtures>;
  texel: number;
  layoutKey: string;
  charts: number;
  fill: number;
};

/** Thin parts get fewer texels: slats are 4 cm wide and lit almost evenly along their length. */
const DENSITY: Partial<Record<PartId, number>> = { ceiling: 0.75, soffit: 0.75, cladSlats: 0.5, raftSlats: 0.35, cladFrame: 0.6, display: 0.4, slats: 0.4 };

/**
 * The baked shell of a type. `texel` (metres per texel) comes from the manifest at run time, so the
 * packing is exactly the bake's; the bake script leaves it out and the packer picks it.
 */
export function bakedShell(type: BakeType, texel?: number): BakedShell {
  const level = LEVEL[type];
  const layout: FloorLayout = layoutFor(level, HQ_SEED_DEFAULT);
  const plate = plateFor(level);
  const height = clearHeight(level);
  const core = layout.walkable.blockers.filter((b) => b.kind === "core");
  const clad = coreCladding(plate, height, DOOR_TOP);
  const rafts = raftGeometry(layout, height);
  const sills = level === 0 ? null : sillGeometry(plate, level === CEO_LEVEL);
  const source: [PartId, BufferGeometry | null][] = [
    ["floor", octagonPlate(plate, "up")],
    // The ceiling cap sits at the clear height; the shell draws it there, so bake it there.
    ["ceiling", octagonPlate(plate, "down").clone().translate(0, height, 0)],
    ["soffit", soffitGeometry(plate, height)],
    ["columns", columnGeometry(plate, height)],
    ["core", coreGeometry(plate, core)],
    ["cladSlats", clad.slats],
    ["cladDark", clad.dark],
    ["cladFrame", clad.frame],
    ["sills", sills],
    ["raftSlats", rafts.slats],
    // Fixed layouts only: the office floors' feature walls differ per floor.
    ...FEATURES.map((f): [PartId, BufferGeometry | null] => [f, type === "office" ? null : (featureGeometry(layout)[f] ?? null)]),
  ];
  const present = source.filter((s): s is [PartId, BufferGeometry] => s[1] !== null);
  const [w, h] = ATLAS[type];
  const result = unwrap(present.map(([id, geometry]) => ({ geometry, density: DENSITY[id] ?? 1 })), w, h, texel);
  // Every part, the ceiling included, is drawn from the floor of the level.
  const parts = present.map(([id], i) => ({ id, geometry: result.geometries[i] }));
  const floorMap = result.planes[0];
  if (!floorMap) throw new Error("bakedShell: the floor has no horizontal chart");
  return {
    type,
    level,
    height,
    parts,
    floorMap,
    fixtures: buildFixtures(layout, plate, height),
    texel: result.texel,
    layoutKey: result.layoutKey,
    charts: result.charts,
    fill: result.fill,
  };
}

// --- Lights and surfaces for the bake ------------------------------------------------------------

type Rgb = [number, number, number];
export type ThemeLights = {
  /** Sky seen through the glass: colour and strength (Blender world background). */
  sky: { color: Rgb; strength: number };
  /** Per role: colour and power in watts (area lights: per square metre of emitter; spots: each). */
  roles: Record<LightRole, { color: Rgb; power: number }>;
};

/**
 * The lighting design per theme. Default: a bright daylight office, warm white fixtures (about
 * 3500 K) and cool sky through the glass. Halloween: the sky is dusk, the linear lights are
 * nearly off, and warm amber pools (downlights, washers, the slot by the glass) carry the room.
 */
export const BAKE_LIGHTS: Record<Theme, ThemeLights> = {
  default: {
    sky: { color: [0.78, 0.87, 1.0], strength: 1.2 },
    roles: {
      panel: { color: [1.0, 0.93, 0.84], power: 620 },
      uplight: { color: [1.0, 0.94, 0.88], power: 260 },
      downlight: { color: [1.0, 0.86, 0.68], power: 18 },
      washer: { color: [1.0, 0.84, 0.64], power: 14 },
      cove: { color: [1.0, 0.78, 0.55], power: 450 },
      raft: { color: [1.0, 0.8, 0.58], power: 500 },
    },
  },
  halloween: {
    sky: { color: [0.3, 0.24, 0.5], strength: 0.22 },
    roles: {
      panel: { color: [1.0, 0.62, 0.32], power: 10 },
      uplight: { color: [1.0, 0.55, 0.25], power: 22 },
      downlight: { color: [1.0, 0.55, 0.22], power: 34 },
      washer: { color: [1.0, 0.42, 0.12], power: 34 },
      cove: { color: [1.0, 0.42, 0.1], power: 800 },
      raft: { color: [1.0, 0.5, 0.18], power: 450 },
    },
  },
};

const lin = (c: { r: number; g: number; b: number }, k = 1): Rgb => [c.r * k, c.g * k, c.b * k];

/** Average linear albedo of each finish's texture as the app draws it (measured from the scans). */
const FLOOR_ALBEDO: Record<Theme, Record<Finish, Rgb>> = {
  default: { stone: [0.52, 0.49, 0.45], oak: [0.55, 0.43, 0.3], smoked: [0.13, 0.1, 0.07], herringbone: [0.15, 0.11, 0.08], terrazzo: [0.5, 0.49, 0.46], concrete: [0.24, 0.235, 0.22], carpet: [0.032, 0.033, 0.05] },
  halloween: { stone: [0.18, 0.17, 0.16], oak: [0.18, 0.14, 0.1], smoked: [0.07, 0.05, 0.04], herringbone: [0.08, 0.06, 0.04], terrazzo: [0.2, 0.2, 0.19], concrete: [0.056, 0.055, 0.052], carpet: [0.014, 0.015, 0.022] },
};

/** The bake's diffuse colour of each part (linear), so light bounces with the right tint. */
export function partAlbedo(type: BakeType, id: PartId, theme: Theme): Rgb {
  const p = paletteFor(theme);
  const oak: Rgb = theme === "halloween" ? [0.16, 0.11, 0.07] : [0.42, 0.29, 0.17];
  switch (id) {
    case "floor":
      return FLOOR_ALBEDO[theme][baseFinish(LEVEL[type])];
    case "ceiling":
    case "soffit":
      return lin(p.ceiling, 0.95);
    case "columns":
      return lin(p.wall);
    case "core":
      return lin(p.core);
    case "cladSlats":
    case "raftSlats":
      return oak;
    case "cladDark":
      return lin(p.panelDark);
    case "cladFrame":
      return lin(p.bronze, 0.4);
    case "sills":
      return lin(p.sill);
    case "accentMeeting":
    case "accentKitchen":
    case "accentLobby":
      return lin(p[id]);
    case "display":
      return lin(p.screenOff);
    case "plaster":
      return lin(p.core);
    case "slats":
      return oak;
  }
}
