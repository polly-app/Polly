// What a space screen shows, in order: the user's choice for it (a space, or nothing); on a team's
// floor the team's main space; else, on an HQ floor, the main space of the first agent, in desk
// order, at the desks beside it; else nothing. A studio floor shows only its team's space by itself:
// anything else is put there by the user. Pure.
//
// A screen's key is `<building>:<screen id>`: the building is `hq` or a department's id, the screen
// id is the layout's (`L3-S1`). On an HQ office floor `S1` stands by desks 1 to 4, `S2` by 5 to 8;
// a studio floor's one screen takes all of the floor's residents.

import { isOfficeLevel } from "../../interior/officeLevels";
import type { DeskId } from "../../interior/types";
import { mainSpace } from "../byOwner";
import type { ScreenChoices, SpaceMeta } from "../types";

export const HQ = "hq";
/** HQ office floors: desks per screen. */
export const DESKS_PER_SCREEN = 4;

export type ScreenContext = {
  key: string;
  level: number;
  /** The team whose floor it is (HQ office floors), or null. */
  teamId: string | null;
  /** The department whose tower it is in, or null for the HQ. */
  deptId: string | null;
  /** The agents at the desks beside the screen, in desk order. */
  nearby: string[];
};

export type ScreenPick = {
  spaceId: string | null;
  /** Why: the user chose it (or chose nothing), or what the screen falls back to. */
  why: "chosen" | "nothing" | "team" | "desk" | "empty";
};

export const screenKey = (building: string, screenId: string): string => `${building}:${screenId}`;

/** "Floor 3, screen 1"; on a studio floor, whose first screen is the studio's own, "Floor 1,
 *  second screen". */
export function screenLabel(level: number, screenId: string, studio = false): string {
  if (studio) return `Floor ${level}, second screen`;
  const n = /-S(\d+)$/.exec(screenId)?.[1] ?? "1";
  return `Floor ${level}, screen ${n}`;
}

export function screenSpace(ctx: ScreenContext, choices: ScreenChoices, spaces: Readonly<Record<string, SpaceMeta>>): ScreenPick {
  const chosen = choices[ctx.key];
  if (chosen !== undefined) {
    if (chosen === "") return { spaceId: null, why: "nothing" };
    if (spaces[chosen]) return { spaceId: chosen, why: "chosen" };
    // A choice of a space that is gone falls back to automatic.
  }
  return automatic(ctx, spaces);
}

/** What the screen shows when the user has not chosen: each owner's main space. */
export function automatic(ctx: ScreenContext, spaces: Readonly<Record<string, SpaceMeta>>): ScreenPick {
  const team = mainSpace(spaces, ctx.teamId);
  if (team) return { spaceId: team.id, why: "team" };
  // A studio has no space of its own on its screens, nor its residents' by default.
  if (ctx.deptId) return { spaceId: null, why: "empty" };
  for (const id of ctx.nearby) {
    const agent = mainSpace(spaces, id);
    if (agent) return { spaceId: agent.id, why: "desk" };
  }
  return { spaceId: null, why: "empty" };
}

const ordinal = (desk: DeskId): number => Number(/-D(\d+)$/.exec(desk)?.[1] ?? "0");
const levelOf = (desk: DeskId): number => Number(/^L(\d+)-/.exec(desk)?.[1] ?? "0");

/** An HQ office floor's screen `n` (1 or 2): who sits beside it, from the desk assignment. */
export function hqScreen(level: number, n: number, assignment: Readonly<Record<string, DeskId>>, teamId: string | null): ScreenContext {
  const first = (n - 1) * DESKS_PER_SCREEN + 1;
  const nearby = Object.entries(assignment)
    .filter(([, desk]) => levelOf(desk) === level && ordinal(desk) >= first && ordinal(desk) < first + DESKS_PER_SCREEN)
    .sort((a, b) => ordinal(a[1]) - ordinal(b[1]))
    .map(([id]) => id);
  return { key: screenKey(HQ, `L${level}-S${n}`), level, teamId, deptId: null, nearby };
}

/** A studio floor's screen: its residents on that floor, in desk order, and the team whose floor it
 *  is (null on the studio's own floors). */
export function studioScreen(deptId: string, level: number, places: ReadonlyMap<string, { level: number; desk: number }>, teamId: string | null = null): ScreenContext {
  const nearby = [...places].filter(([, p]) => p.level === level).sort((a, b) => a[1].desk - b[1].desk).map(([id]) => id);
  return { key: screenKey(deptId, `L${level}-S1`), level, teamId, deptId, nearby };
}

/** Levels of the HQ that have someone at a desk (office floors only), lowest first. */
export function peopledLevels(assignment: Readonly<Record<string, DeskId>>, extra: readonly number[] = []): number[] {
  const levels = new Set<number>(extra);
  for (const desk of Object.values(assignment)) {
    const l = levelOf(desk);
    if (isOfficeLevel(l)) levels.add(l);
  }
  return [...levels].filter(isOfficeLevel).sort((a, b) => a - b);
}
