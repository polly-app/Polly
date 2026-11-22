// Which templates show, in what order, and the plain sentences the cards and hire sheet say.
// Pure: no React, no network.

import { describe, timing as fullTiming } from "../schedules/timing";
import type { Timing } from "../schedules/types";
import type { Category, Group, Template, TemplateSchedule } from "./types";

export type Filter = { group: Group | "all"; category: string | null; query: string };
export const NO_FILTER: Filter = { group: "all", category: null, query: "" };

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9&]+/).filter(Boolean);

export function matches(t: Template, f: Filter, appName: (slug: string) => string = (s) => s): boolean {
  if (f.group !== "all" && t.group !== f.group) return false;
  if (f.category && t.category !== f.category) return false;
  const q = words(f.query);
  if (q.length === 0) return true;
  const hay = [t.name, t.title, t.profile.summary, t.category, ...t.apps.map((a) => appName(a.app)), ...t.starters].join(" ").toLowerCase();
  return q.every((w) => hay.includes(w));
}

/** The categories worth a chip for this group, in catalog order, with how many templates each has. */
export function chips(categories: Category[], templates: Template[], group: Group | "all"): { category: Category; count: number }[] {
  return categories
    .filter((c) => group === "all" || c.group === group)
    .map((category) => ({ category, count: templates.filter((t) => t.category === category.id).length }))
    .filter((c) => c.count > 0);
}

/** A template schedule's timing with every field filled. */
export const timingOf = (r: TemplateSchedule): Timing => fullTiming(r.timing.every, r.timing);

/** "Every weekday at 8:00" */
export const scheduleLine = (r: TemplateSchedule): string => describe(timingOf(r));

/** Which schedules start ticked. */
export const defaultSchedules = (t: Template): number[] => t.schedules.flatMap((r, i) => (r.on ? [i] : []));

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
