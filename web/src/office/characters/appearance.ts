// Which character someone is. The user picks theirs; every agent gets a random one from the
// catalog that isn't the user's (and isn't already taken by another agent while any are left),
// a woman's for a woman's name and a man's for a man's (`nameGender`). Assignment is seeded by the
// agent id, so the same agent keeps the same character.

import { brand } from "../../shared/brand";
import { mulberry32 } from "../world/noise";
import { avatarById, INSTALLED_AVATARS } from "./catalog";
import { nameGender } from "./nameGender";

/** An agent to give a character: its id, and its name when known (to match the character). */
export type AvatarFor = string | { id: string; name?: string };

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
 * Character for a newly hired agent: random (seeded by its id), never the user's character, of
 * the gender its name suggests, and not one in `taken` unless every such character is in use.
 */
export function pickAgentAvatar(agentId: string, userAvatar: string, taken: ReadonlySet<string> = new Set(), salt = 0, name?: string): string {
  const gender = nameGender(name);
  const pool = INSTALLED_AVATARS.filter((a) => a.id !== userAvatar && (!gender || a.gender === gender)).map((a) => a.id);
  const free = pool.filter((id) => !taken.has(id));
  const choices = free.length ? free : pool;
  return choices[Math.floor(mulberry32(hashString(`${agentId}:${salt}`))() * choices.length)];
}

/** Characters for a whole team, distinct from each other and from the user. */
export function assignAgentAvatars(agents: readonly AvatarFor[], userAvatar: string, salt = 0): Map<string, string> {
  const taken = new Set<string>();
  const out = new Map<string, string>();
  for (const who of agents) {
    const { id, name } = typeof who === "string" ? { id: who, name: undefined } : who;
    const avatar = pickAgentAvatar(id, userAvatar, taken, salt, name);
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
export function avatarsInUse(userAvatar: string, agents: readonly AvatarFor[], salt = 0): string[] {
  const assigned = assignAgentAvatars([...agents, "reception"], userAvatar, salt);
  return [...new Set([avatarById(userAvatar).id, ...assigned.values()])];
}
