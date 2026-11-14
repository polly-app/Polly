// What a character looks like, and the seeded generator that dresses agents for their department.
// The user's own avatar is set freely in the customizer; agents get a curated, deterministic look:
// same agent id -> same person, outfit colours and accessories every time.

import { brand } from "../../shared/brand";
import { mulberry32 } from "../world/noise";
import { avatarById, INSTALLED_AVATARS, type Style } from "./catalog";

export type Department = "ceo" | "support" | "inbox" | "marketing" | "research" | "design" | "engineering";
export type Harness = "kiro" | "claude-code" | "codex" | "gemini-cli" | "opencode" | "goose";

export const HARNESS_COLORS: Record<Harness, string> = {
  kiro: brand.purple,
  "claude-code": "#d97757",
  codex: "#10a37f",
  "gemini-cli": brand.blue,
  opencode: "#f5a524",
  goose: brand.pink,
};

/** Garment colours; null keeps the avatar's original clothing. */
export type Outfit = { top: string | null; bottom: string | null; shoes: string | null };
export type Garment = keyof Outfit;

export type Appearance = {
  avatar: string;
  outfit: Outfit;
  glasses: boolean;
  headset: boolean;
  /** Badge colour (the agent's harness colour), or null for no badge. */
  badge: string | null;
};

export const ORIGINAL_OUTFIT: Outfit = { top: null, bottom: null, shoes: null };

type Swatch = { label: string; value: string };

// Curated, office-friendly palettes for each garment.
export const PALETTES: Record<Garment, Swatch[]> = {
  top: [
    { label: "White", value: "#f2f0eb" },
    { label: "Light grey", value: "#c4c4c0" },
    { label: "Charcoal", value: "#3a3b3f" },
    { label: "Black", value: "#18181b" },
    { label: "Navy", value: "#1f2a44" },
    { label: "Sky", value: "#8fb6dc" },
    { label: "Teal", value: "#2f7c7a" },
    { label: "Sage", value: "#9aae8c" },
    { label: "Olive", value: "#5d6a38" },
    { label: "Burgundy", value: "#6c2232" },
    { label: "Red", value: "#b0282f" },
    { label: "Coral", value: "#e07a5f" },
    { label: "Mustard", value: "#d1a23a" },
    { label: "Camel", value: "#c4a27a" },
    { label: "Lavender", value: "#b4a3d8" },
    { label: "Pink", value: "#e2a0b4" },
    { label: "Polly purple", value: brand.purple },
  ],
  bottom: [
    { label: "Denim", value: "#3d5778" },
    { label: "Dark denim", value: "#25324a" },
    { label: "Black", value: "#18181b" },
    { label: "Charcoal", value: "#3a3b3f" },
    { label: "Grey", value: "#8a8a87" },
    { label: "Navy", value: "#1f2a44" },
    { label: "Khaki", value: "#b9a27a" },
    { label: "Beige", value: "#d6c3a2" },
    { label: "Brown", value: "#5a4030" },
    { label: "Olive", value: "#5d6a38" },
    { label: "White", value: "#ece8df" },
  ],
  shoes: [
    { label: "Black", value: "#161618" },
    { label: "Brown", value: "#4a3020" },
    { label: "Tan", value: "#a0703f" },
    { label: "White", value: "#ecece8" },
    { label: "Grey", value: "#7d7d7a" },
    { label: "Navy", value: "#1f2a44" },
  ],
};

// Department dress codes: which avatar styles an agent in that team may wear...
const DRESS_CODE: Record<Department, Style[]> = {
  ceo: ["business"],
  support: ["smart", "casual"],
  inbox: ["smart", "business"],
  marketing: ["smart", "casual", "business"],
  research: ["smart", "business"],
  design: ["casual", "smart"],
  engineering: ["casual", "smart"],
};

// ...and the shirt colours that suit the team.
const TEAM_TOPS: Record<Department, string[]> = {
  ceo: ["White", "Navy", "Charcoal"],
  support: ["White", "Sky", "Navy", "Teal", "Light grey"],
  inbox: ["White", "Light grey", "Navy", "Sky", "Lavender"],
  marketing: ["Coral", "Mustard", "Pink", "White", "Red", "Polly purple"],
  research: ["White", "Sky", "Navy", "Charcoal", "Sage"],
  design: ["Black", "Mustard", "Sage", "Coral", "Lavender", "Olive", "White"],
  engineering: ["Black", "Charcoal", "Navy", "Olive", "Light grey"],
};
const SUIT_COLORS = ["Navy", "Charcoal", "Black", "Burgundy", "Camel"];
const CASUAL_BOTTOMS = ["Denim", "Dark denim", "Black", "Charcoal", "Khaki", "Navy"];

const GLASSES_CHANCE: Record<Department, number> = {
  ceo: 0.2, support: 0.15, inbox: 0.2, marketing: 0.15, research: 0.5, design: 0.35, engineering: 0.3,
};
const HEADSET_CHANCE: Record<Department, number> = {
  ceo: 0, support: 0.85, inbox: 0.5, marketing: 0.05, research: 0.05, design: 0.1, engineering: 0.15,
};

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const swatch = (garment: Garment, label: string) => PALETTES[garment].find((s) => s.label === label)?.value ?? null;

/** Deterministic, department-appropriate look for an agent. */
export function generateAgentAppearance(agentId: string, department: Department, harness: Harness, salt = 0): Appearance {
  const r = mulberry32(hashString(`${agentId}:${salt}`));
  const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)];
  const allowed = DRESS_CODE[department];
  const pool = INSTALLED_AVATARS.filter((a) => a.agentPool && allowed.includes(a.style));
  const avatar = pick(pool.length ? pool : INSTALLED_AVATARS);

  let outfit: Outfit;
  if (avatar.style === "business") {
    // Suits: recolour jacket and trousers together most of the time.
    const suit = r() < 0.35 ? null : swatch("top", pick(SUIT_COLORS));
    outfit = { top: suit, bottom: suit && r() < 0.8 ? swatch("bottom", pick(["Black", "Charcoal", "Navy"])) : null, shoes: null };
    if (suit === swatch("top", "Navy")) outfit.bottom = swatch("bottom", "Navy");
  } else {
    outfit = {
      top: r() < 0.25 ? null : swatch("top", pick(TEAM_TOPS[department])),
      bottom: r() < 0.55 ? null : swatch("bottom", pick(CASUAL_BOTTOMS)),
      shoes: r() < 0.8 ? null : swatch("shoes", pick(["Black", "Brown", "White"])),
    };
  }

  return {
    avatar: avatar.id,
    outfit,
    glasses: !avatar.builtInGlasses && r() < GLASSES_CHANCE[department],
    headset: r() < HEADSET_CHANCE[department],
    badge: HARNESS_COLORS[harness],
  };
}

export const DEFAULT_USER_APPEARANCE: Appearance = {
  avatar: "Business_Male_02",
  outfit: ORIGINAL_OUTFIT,
  glasses: false,
  headset: false,
  badge: null,
};

const isColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/** Fills gaps in a stored appearance (older saves, removed avatars). */
export function normalizeAppearance(a: Partial<Appearance> | null | undefined): Appearance {
  const base = { ...DEFAULT_USER_APPEARANCE, ...(a ?? {}) };
  // Older saves stored hue/saturation sliders; those reset to the original clothing.
  const raw = (base.outfit ?? {}) as Record<string, unknown>;
  const outfit: Outfit = {
    top: isColor(raw.top) ? raw.top : null,
    bottom: isColor(raw.bottom) ? raw.bottom : null,
    shoes: isColor(raw.shoes) ? raw.shoes : null,
  };
  const { avatar, glasses, headset, badge } = base;
  return { avatar: avatarById(avatar).id, outfit, glasses, headset, badge };
}
