// Which character someone is. The user picks theirs; every agent gets a random one from the
// catalog that isn't the user's (and isn't already taken by another agent while any are left).
// Assignment is seeded by the agent id, so the same agent keeps the same character.

import { brand } from "../../shared/brand";
import { mulberry32 } from "../world/noise";
import { avatarById, INSTALLED_AVATARS } from "./catalog";

export type Department = "ceo" | "support" | "inbox" | "marketing" | "research" | "design" | "engineering";
export type Harness = "kiro" | "claude-code" | "codex" | "gemini-cli" | "opencode" | "goose" | "hermes";

export const HARNESS_COLORS: Record<Harness, string> = {
  kiro: brand.purple,
  "claude-code": "#d97757",
  codex: "#10a37f",
  "gemini-cli": brand.blue,
  opencode: "#f5a524",
  goose: brand.lime,
  hermes: brand.yellow,
};

export type Appearance = {
  avatar: string;
  /** Badge colour (the agent's harness colour), or null for no badge. */
  badge: string | null;
};

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Character for a newly hired agent: random (seeded by its id), never the user's character, and
 * not one in `taken` unless every character is already in use.
 */
export function pickAgentAvatar(agentId: string, userAvatar: string, taken: ReadonlySet<string> = new Set(), salt = 0): string {
  const pool = INSTALLED_AVATARS.map((a) => a.id).filter((id) => id !== userAvatar);
  const free = pool.filter((id) => !taken.has(id));
  const choices = free.length ? free : pool;
  return choices[Math.floor(mulberry32(hashString(`${agentId}:${salt}`))() * choices.length)];
}

/** Characters for a whole team, distinct from each other and from the user. */
export function assignAgentAvatars(agentIds: string[], userAvatar: string, salt = 0): Map<string, string> {
  const taken = new Set<string>();
  const out = new Map<string, string>();
  for (const id of agentIds) {
    const avatar = pickAgentAvatar(id, userAvatar, taken, salt);
    taken.add(avatar);
    out.set(id, avatar);
  }
  return out;
}

export const DEFAULT_USER_APPEARANCE: Appearance = { avatar: "Business_Male_02", badge: null };

/** Fills gaps in a stored appearance (older saves, removed characters). */
export function normalizeAppearance(a: Partial<Appearance> | null | undefined): Appearance {
  return { avatar: avatarById(a?.avatar ?? DEFAULT_USER_APPEARANCE.avatar).id, badge: null };
}

/**
 * Every character on screen for this user and team: the user's, one per agent, and the
 * receptionist's (assigned after the agents, as the lobby does). Distinct ids, user first.
 */
export function avatarsInUse(userAvatar: string, agentIds: readonly string[], salt = 0): string[] {
  const assigned = assignAgentAvatars([...agentIds, "reception"], userAvatar, salt);
  return [...new Set([avatarById(userAvatar).id, ...assigned.values()])];
}
