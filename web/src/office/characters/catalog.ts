// Curated Microsoft Rocketbox avatars (MIT) suitable for an office: everyday and business wear only.
// Uniformed professions (police, fire, construction, military, medical, pilots...) are left out on
// purpose. `installed` marks avatars converted into public/models/characters; the rest are the
// approved pool to convert next with the same Blender pipeline.

export type Gender = "f" | "m";
/** Dress style, used for department dress codes. */
export type Style = "business" | "smart" | "casual";

export type AvatarEntry = {
  id: string;
  gender: Gender;
  style: Style;
  label: string;
  /** Random agents may use it (false when the face is fully covered, so agents stay recognisable). */
  agentPool: boolean;
  /** Avatar already wears glasses, so the glasses accessory is skipped. */
  builtInGlasses: boolean;
  installed: boolean;
};


const INSTALLED = new Set([
  "Business_Male_02",
  "Business_Female_02",
  "Female_Adult_01",
  "Female_Adult_13",
  "Male_Adult_09",
  "Male_Adult_14",
]);

const BUILT_IN_GLASSES = new Set(["Business_Female_02"]);

function entry(id: string, style: Style, label: string, agentPool = true): AvatarEntry {
  return {
    id,
    gender: id.includes("Female") ? "f" : "m",
    style,
    label,
    agentPool,
    builtInGlasses: BUILT_IN_GLASSES.has(id),
    installed: INSTALLED.has(id),
  };
}

export const CATALOG: AvatarEntry[] = [
  entry("Business_Female_01", "business", "Black suit"),
  entry("Business_Female_02", "business", "Burgundy blazer"),
  entry("Business_Female_03", "business", "Skirt suit"),
  entry("Business_Female_04", "business", "Pinstripe suit"),
  entry("Business_Male_01", "business", "Black suit, red tie"),
  entry("Business_Male_02", "business", "Navy suit"),
  entry("Business_Male_03", "business", "Charcoal suit"),
  entry("Business_Male_04", "business", "Waistcoat"),
  entry("Business_Male_05", "business", "Dark suit, violet tie"),
  entry("Business_Male_06", "business", "White shirt"),
  entry("Business_Male_07", "business", "Shirt and tie, jeans"),
  entry("Female_Adult_01", "smart", "Pink shirt, jeans"),
  entry("Female_Adult_02", "smart", "Blouse, denim skirt"),
  entry("Female_Adult_03", "casual", "Purple top"),
  entry("Female_Adult_04", "casual", "Leather jacket"),
  entry("Female_Adult_05", "smart", "Pink blazer, jeans"),
  entry("Female_Adult_06", "smart", "Hijab, long dress"),
  entry("Female_Adult_07", "casual", "Brown jacket, boots"),
  entry("Female_Adult_08", "casual", "Grey tee, jeans"),
  entry("Female_Adult_09", "smart", "Cardigan"),
  entry("Female_Adult_10", "smart", "Abaya, niqab", false),
  entry("Female_Adult_11", "smart", "Brown dress"),
  entry("Female_Adult_12", "casual", "Hoodie, shorts"),
  entry("Female_Adult_13", "casual", "Grey top, jeans"),
  entry("Female_Adult_14", "smart", "Wrap cardigan"),
  entry("Female_Adult_15", "smart", "Blue shirt, skirt"),
  entry("Female_Adult_16", "smart", "Burqa", false),
  entry("Female_Adult_17", "casual", "Green tee"),
  entry("Male_Adult_01", "casual", "Striped polo"),
  entry("Male_Adult_02", "smart", "Sweater"),
  entry("Male_Adult_03", "smart", "Grey blazer"),
  entry("Male_Adult_04", "casual", "Hoodie"),
  entry("Male_Adult_05", "casual", "Utility vest"),
  entry("Male_Adult_06", "casual", "Red sweater"),
  entry("Male_Adult_07", "smart", "Cardigan"),
  entry("Male_Adult_08", "smart", "Light blue shirt"),
  entry("Male_Adult_09", "casual", "Dark tee, jeans"),
  entry("Male_Adult_10", "casual", "Track jacket"),
  entry("Male_Adult_11", "casual", "Dark shirt, jeans"),
  entry("Male_Adult_12", "casual", "Denim jacket"),
  entry("Male_Adult_13", "smart", "Argyle sweater"),
  entry("Male_Adult_14", "smart", "Shirt, chinos"),
  entry("Male_Adult_15", "smart", "Kurta, cap"),
  entry("Male_Adult_16", "casual", "Blue tee"),
  entry("Male_Adult_17", "casual", "Blue track jacket"),
  entry("Male_Adult_18", "casual", "Grey hoodie"),
  entry("Male_Adult_19", "smart", "Thobe, keffiyeh"),
  entry("Male_Adult_20", "casual", "Brown sweater"),
  entry("Male_Adult_21", "smart", "Thobe"),
];

export const INSTALLED_AVATARS = CATALOG.filter((a) => a.installed);

export function avatarById(id: string): AvatarEntry {
  return CATALOG.find((a) => a.id === id && a.installed) ?? INSTALLED_AVATARS[0];
}

const BASE = `${import.meta.env.BASE_URL}models/characters/`;
export const avatarUrl = (id: string) => `${BASE}${id}.glb`;
export const thumbUrl = (id: string) => `${BASE}thumbs/${id}.jpg`;
/** Garment mask (R top, G bottom, B shoes) and its metadata, from scripts/characters/garment_masks.py. */
export const maskUrl = (id: string) => `${BASE}masks/${id}.png`;
export const maskMetaUrl = (id: string) => `${BASE}masks/${id}.json`;

export type GarmentStats = { lum: number; color: string; share: number };
export type GarmentMeta = { top: GarmentStats; bottom: GarmentStats; shoes: GarmentStats; hair?: { lum: number } };

export const CLIP_NAMES = ["idle", "talk", "walk", "wave", "phone", "sit"] as const;
export type ClipName = (typeof CLIP_NAMES)[number];
export const clipUrl = (gender: Gender, clip: ClipName) => `${BASE}anims/${gender}_${clip}.glb`;
