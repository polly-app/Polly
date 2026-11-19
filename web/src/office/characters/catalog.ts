// Microsoft Rocketbox avatars (MIT) used in the office, shown as authored (no recolouring).
// Office-appropriate everyday and business wear only: uniformed professions are left out on
// purpose. Every entry is converted into public/models/characters by scripts/characters/build.sh.

export type Gender = "f" | "m";

export type AvatarEntry = {
  id: string;
  gender: Gender;
  label: string;
  installed: boolean;
};

function entry(id: string, label: string): AvatarEntry {
  return { id, gender: id.includes("Female") ? "f" : "m", label, installed: true };
}

export const CATALOG: AvatarEntry[] = [
  entry("Business_Female_01", "Black suit"),
  entry("Business_Female_02", "Burgundy blazer"),
  entry("Business_Female_03", "Skirt suit"),
  entry("Business_Female_04", "Pinstripe suit"),
  entry("Business_Male_01", "Black suit, red tie"),
  entry("Business_Male_02", "Navy suit"),
  entry("Business_Male_03", "Charcoal suit"),
  entry("Business_Male_04", "Waistcoat"),
  entry("Business_Male_05", "Dark suit, violet tie"),
  entry("Business_Male_06", "White shirt"),
  entry("Business_Male_07", "Shirt and tie, jeans"),
  entry("Female_Adult_01", "Pink shirt, jeans"),
  entry("Female_Adult_02", "Blouse, denim skirt"),
  entry("Female_Adult_03", "Purple top"),
  entry("Female_Adult_04", "Leather jacket"),
  entry("Female_Adult_05", "Pink blazer, jeans"),
  entry("Female_Adult_07", "Brown jacket, boots"),
  entry("Female_Adult_08", "Grey tee, jeans"),
  entry("Female_Adult_09", "Cardigan"),
  entry("Female_Adult_11", "Brown dress"),
  entry("Female_Adult_12", "Hoodie, shorts"),
  entry("Female_Adult_13", "Grey top, jeans"),
  entry("Female_Adult_14", "Wrap cardigan"),
  entry("Female_Adult_15", "Blue shirt, skirt"),
  entry("Female_Adult_17", "Green tee"),
  entry("Male_Adult_01", "Striped polo"),
  entry("Male_Adult_02", "Sweater"),
  entry("Male_Adult_03", "Grey blazer"),
  entry("Male_Adult_04", "Hoodie"),
  entry("Male_Adult_05", "Utility vest"),
  entry("Male_Adult_06", "Red sweater"),
  entry("Male_Adult_07", "Cardigan"),
  entry("Male_Adult_08", "Light blue shirt"),
  entry("Male_Adult_09", "Dark tee, jeans"),
  entry("Male_Adult_10", "Track jacket"),
  entry("Male_Adult_11", "Dark shirt, jeans"),
  entry("Male_Adult_12", "Denim jacket"),
  entry("Male_Adult_13", "Argyle sweater"),
  entry("Male_Adult_14", "Shirt, chinos"),
  entry("Male_Adult_15", "Kurta, cap"),
  entry("Male_Adult_16", "Blue tee"),
  entry("Male_Adult_17", "Blue track jacket"),
  entry("Male_Adult_18", "Grey hoodie"),
  entry("Male_Adult_20", "Brown sweater"),
];

export const INSTALLED_AVATARS = CATALOG.filter((a) => a.installed);

export function avatarById(id: string): AvatarEntry {
  return CATALOG.find((a) => a.id === id && a.installed) ?? INSTALLED_AVATARS[0];
}

const BASE = `${import.meta.env.BASE_URL}models/characters/`;
/**
 * Avatars and clips load from the Optimized_Assets (public/models-opt/, written by `pnpm assets`:
 * KTX2 textures, meshopt geometry). The Asset_Loader falls back to the source in models/ if the
 * decoders or the optimized file fail.
 */
const OPT = `${import.meta.env.BASE_URL}models-opt/characters/`;
export const avatarUrl = (id: string) => `${OPT}${id}.glb`;
export const thumbUrl = (id: string) => `${BASE}thumbs/${id}.jpg`;
/** Head-and-shoulders portrait on a clear background (scripts/characters/portraits.mjs). */
export const portraitUrl = (id: string) => `${BASE}portraits/${id}.webp`;

/**
 * Clip files per gender. `walk` and `run` are what callers ask for; `brisk` and `sprint` are only
 * loaded for the player's body (see PLAYER_CLIPS).
 */
export const CLIP_NAMES = ["idle", "talk", "walk", "run", "wave", "phone", "sit", "brisk", "sprint"] as const;
/** Clips that move the character over the ground; their playback rate follows the actual speed. */
export const LOCOMOTION: readonly ClipName[] = ["walk", "run"];
export type ClipName = (typeof CLIP_NAMES)[number];
/** A clip a character can play: a file clip, or `dash`, run and sprint blended (rigTemplate.ts). */
export type PlayClip = ClipName | "dash";
/**
 * What a speed-driven body (the player, remote people) plays for walk and run. The agents' walk
 * clip covers ~1.0 m/s and the run clip ~2.8 m/s, so at the player's 1.45 and 4.2 m/s they had to
 * play about 1.45 times too fast (quick, tiny steps). These match those speeds at about 1x.
 */
export const PLAYER_CLIPS: Partial<Record<ClipName, PlayClip>> = { walk: "brisk", run: "dash" };
export const clipUrl = (gender: Gender, clip: ClipName) => `${OPT}anims/${gender}_${clip}.glb`;
