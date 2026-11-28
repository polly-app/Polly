// The seasonal decor's models (public/models/seasonal/, converted by scripts/seasonal/convert.py;
// sources and credits in public/models/seasonal/CREDITS.md): how big each is in the office and how
// its materials are adjusted. Sizes are real-world metres; `prepareModel` fits each file to them.

import type { MeshStandardMaterial } from "three";
import type { ModelSpec } from "../modelKit";
import { keepCanvasAlpha } from "./blend";
import { snowify } from "./snowy";

const base = (import.meta.env?.BASE_URL ?? "./").replace(/\/?$/, "/");
export const seasonModelUrl = (file: string) => `${base}models/seasonal/${file}.glb`;

/** A light snow dusting on a tree's needles (the snowy tree model has its own baked snow). */
const dusted = (amount: number): ModelSpec["adjust"] => (_name, m) => void snowify(m as MeshStandardMaterial, amount);

/** Candle wax and flames read warm and lit, whatever the room light. */
const flames: ModelSpec["adjust"] = (name, m) => {
  if (/initialShadingGroup|flame/i.test(name)) {
    m.emissive.set("#ffb45a");
    m.emissiveIntensity = 2.4;
    m.toneMapped = false;
  }
};

/** Lantern glass lit from inside: warm, see-through; the lamp inside glows like a flame. */
const lanternGlass: ModelSpec["adjust"] = (name, m) => {
  if (/glass/i.test(name)) {
    m.alphaMap = null;
    m.transparent = true;
    m.opacity = 0.42;
    m.depthWrite = false;
    keepCanvasAlpha(m, false);
    m.color.set("#ffcf96");
    m.emissive.set("#ff9b45");
    m.emissiveIntensity = 0.55;
    m.toneMapped = false;
  } else if (/lamp/i.test(name)) {
    m.emissive.set("#ffb45a");
    m.emissiveIntensity = 2.6;
    m.toneMapped = false;
  }
};

/** A jack-o'-lantern's carved face and inside glow (the model's own emissive, made strong). */
const lit: ModelSpec["adjust"] = (_name, m) => {
  if (m.emissiveMap || m.emissive.getHex() !== 0) m.emissiveIntensity = Math.max(m.emissiveIntensity, 2.2);
};

export const SEASON_MODELS = {
  // --- Halloween ---
  jack_lantern: { file: "jack_lantern", fit: "height", size: { h: 0.4 }, adjust: lit },
  jack_lantern_glow: { file: "jack_lantern_glow", fit: "height", size: { h: 0.34 }, adjust: lit },
  pumpkin_trio: { file: "pumpkin_trio", fit: "width", size: { w: 0.85 } },
  pumpkin_orange: { file: "pumpkin_orange", fit: "height", size: { h: 0.32 } },
  pumpkin_heirloom: { file: "pumpkin_heirloom", fit: "height", size: { h: 0.3 } },
  pumpkin_pale: { file: "pumpkin_pale", fit: "height", size: { h: 0.2 } },
  candles: { file: "candles", fit: "height", size: { h: 0.24 }, adjust: flames },
  candelabra: { file: "candelabra", fit: "height", size: { h: 0.52 } },
  brass_candles: { file: "brass_candles", fit: "width", size: { w: 0.95 } },
  floor_candelabra: { file: "floor_candelabra", fit: "height", size: { h: 1.75 } },
  cauldron: { file: "cauldron", fit: "height", size: { h: 0.62 } },
  crow: { file: "crow", fit: "height", size: { h: 0.3 } },
  cobweb_a: { file: "cobweb_a", fit: "width", size: { w: 0.95 } },
  cobweb_b: { file: "cobweb_b", fit: "width", size: { w: 0.95 } },
  cobweb_c: { file: "cobweb_c", fit: "width", size: { w: 0.95 } },
  autumn_wreath: { file: "autumn_wreath", fit: "width", size: { w: 0.62 }, mount: "wall" },
  hay_bale: { file: "hay_bale", fit: "height", size: { h: 0.46 } },
  ghost: { file: "ghost", fit: "height", size: { h: 0.85 } },
  frankenstein: { file: "frankenstein", fit: "height", size: { h: 1.95 } },
  skeleton: { file: "skeleton", fit: "height", size: { h: 1.15 } },
  lantern: { file: "lantern", fit: "height", size: { h: 0.42 }, adjust: lanternGlass },
  grave_tomb: { file: "grave_1", fit: "width", size: { w: 0.95 } },
  grave_headstone: { file: "grave_2", fit: "height", size: { h: 0.95 } },
  grave_cross: { file: "grave_3", fit: "height", size: { h: 1.15 } },
  grave_block: { file: "grave_4", fit: "width", size: { w: 0.5 } },
  tombstones: { file: "tombstones", fit: "width", size: { w: 1.6 }, adjust: flames },
  skull: { file: "skull", fit: "height", size: { h: 0.2 } },
  potions: { file: "potions", fit: "width", size: { w: 0.55 } },
  spider: { file: "spider", fit: "width", size: { w: 0.22 } },
  lantern_chandelier: { file: "lantern_chandelier", fit: "height", size: { h: 0.95 }, adjust: lanternGlass },
  // --- Christmas ---
  fir: { file: "fir", fit: "height", size: { h: 2.85 } },
  fir_dusted_a: { file: "fir_a", fit: "height", size: { h: 2.4 }, adjust: dusted(0.85) },
  fir_dusted_b: { file: "fir_b", fit: "height", size: { h: 2.1 }, adjust: dusted(0.85) },
  fir_dusted_c: { file: "fir_c", fit: "height", size: { h: 1.8 }, adjust: dusted(0.85) },
  fir_dusted_d: { file: "fir_d", fit: "height", size: { h: 1.3 }, adjust: dusted(0.85) },
  snowy_tree: { file: "snowy_tree", fit: "height", size: { h: 2.2 } },
  santa: { file: "santa", fit: "height", size: { h: 1.72 } },
  nutcracker: { file: "nutcracker", fit: "height", size: { h: 1.3 } },
  snowman: { file: "snowman", fit: "height", size: { h: 1.05 } },
  gifts_elegant: { file: "gifts_elegant", fit: "width", size: { w: 0.95 } },
  gifts_red: { file: "gifts_red", fit: "width", size: { w: 0.9 } },
  gifts_gold: { file: "gifts_gold", fit: "width", size: { w: 0.8 } },
  wreath: { file: "wreath", fit: "width", size: { w: 0.7 }, mount: "wall" },
  stockings: { file: "stockings", fit: "width", size: { w: 1.5 }, mount: "wall" },
  star: { file: "star", fit: "width", size: { w: 0.36 } },
  baubles: { file: "baubles", fit: "width", size: { w: 0.42 } },
  candy_cane: { file: "candy_cane", fit: "height", size: { h: 0.3 } },
  fireplace: { file: "fireplace", fit: "width", size: { w: 1.9 }, mount: "wall", adjust: (name, m) => {
    if (/fire$/i.test(name)) {
      m.emissive.set("#ff8a2a");
      m.emissiveIntensity = 2.2;
      m.toneMapped = false;
    }
  } },
  sleigh: { file: "sleigh", fit: "width", size: { w: 2.1 } },
  reindeer: { file: "reindeer", fit: "height", size: { h: 1.35 } },
  poinsettia: { file: "poinsettia", fit: "height", size: { h: 0.34 } },
  snow_globe: { file: "snow_globe", fit: "height", size: { h: 0.17 } },
  gingerbread: { file: "gingerbread", fit: "width", size: { w: 0.34 } },
} satisfies Record<string, ModelSpec>;

export type SeasonModel = keyof typeof SEASON_MODELS;
