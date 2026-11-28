// What the office setup suggests from the answers so far: the focus areas a kind of work starts
// with, the agents worth hiring for those areas, the apps those agents use, the rules people
// often give every agent, and a first ask for the Chief of Staff. Pure, so it is tested alone.

import type { Template } from "../marketplace/types";

export type Step = "you" | "look" | "focus" | "harness" | "team" | "apps" | "rules" | "companion" | "start";
export const STEPS: Step[] = ["you", "look", "focus", "harness", "team", "apps", "rules", "companion", "start"];

export const STEP_NAMES: Record<Step, string> = {
  you: "About you",
  look: "Your character",
  focus: "What you need",
  harness: "Harness",
  team: "First hires",
  apps: "Apps",
  rules: "House rules",
  companion: "Polly in the notch",
  start: "First ask",
};

export type Work = { id: string; name: string; focus: string[] };

/** What the user does. Each starts a few focus areas ticked, which they can change. */
export const WORKS: Work[] = [
  { id: "founder", name: "Founder", focus: ["code", "inbox", "research", "growth"] },
  { id: "engineer", name: "Engineer", focus: ["code", "research"] },
  { id: "designer", name: "Designer", focus: ["design", "research", "writing"] },
  { id: "product", name: "Product", focus: ["code", "data", "research"] },
  { id: "marketing", name: "Marketing", focus: ["growth", "writing", "data"] },
  { id: "creator", name: "Creator", focus: ["video", "growth", "writing"] },
  { id: "student", name: "Student", focus: ["learning", "research", "writing"] },
  { id: "personal", name: "Just for me", focus: ["inbox", "calendar", "health", "money"] },
];

export type Focus = {
  id: string;
  name: string;
  line: string;
  /** Templates worth hiring for it, best first. Studio work names no template: the studio has people. */
  hires: string[];
  /** Done by a studio's own agents (the office already has them). */
  studio?: "ui" | "media";
};

export const FOCUSES: Focus[] = [
  { id: "code", name: "Code & product", line: "Build, fix and ship", hires: ["software-engineer", "qa-engineer", "product-manager"] },
  { id: "design", name: "Design", line: "Screens and flows", hires: [], studio: "ui" },
  { id: "video", name: "Video & posters", line: "Clips, teasers, art", hires: [], studio: "media" },
  { id: "writing", name: "Writing", line: "Posts, docs, notes", hires: ["writer"] },
  { id: "research", name: "Research", line: "Compare and dig in", hires: ["researcher"] },
  { id: "data", name: "Data", line: "Numbers and charts", hires: ["data-analyst"] },
  { id: "growth", name: "Social & growth", line: "Posts and launches", hires: ["social-media-manager"] },
  { id: "inbox", name: "Inbox", line: "Mail that needs you", hires: ["inbox-manager", "daily-briefing"] },
  { id: "calendar", name: "Calendar", line: "Your week, protected", hires: ["calendar-manager"] },
  { id: "health", name: "Health", line: "Training and food", hires: ["fitness-coach", "nutrition-coach"] },
  { id: "money", name: "Money", line: "Bills and budget", hires: ["bills-and-budget"] },
  { id: "travel", name: "Travel", line: "Trips, planned", hires: ["trip-planner"] },
  { id: "home", name: "Home", line: "Chores and errands", hires: ["home-and-errands"] },
  { id: "learning", name: "Learning", line: "Study, a bit a day", hires: ["study-coach"] },
];

/** How many agents the setup ticks for the user at most; they can tick more. */
export const SUGGESTED_HIRES = 4;

export const focusOf = (id: string): Focus | undefined => FOCUSES.find((f) => f.id === id);
export const workOf = (id: string): Work | undefined => WORKS.find((w) => w.id === id);

/**
 * The agents to suggest for the focus areas, in the order the areas were picked: each area's
 * first template, then the seconds, and so on, without repeats or templates the office already
 * has, and only templates the catalog lists.
 */
export function suggestedHires(focus: readonly string[], templates: readonly Template[], hired: ReadonlySet<string> = new Set()): string[] {
  const known = new Set(templates.map((t) => t.id));
  const lists = focus.map((id) => focusOf(id)?.hires ?? []);
  const out: string[] = [];
  for (let round = 0; lists.some((l) => l.length > round); round++) {
    for (const list of lists) {
      const id = list[round];
      if (id && known.has(id) && !hired.has(id) && !out.includes(id)) out.push(id);
    }
  }
  return out;
}

/** The apps the picked agents use, most wanted first (by how many of them use it, then order). */
export function suggestedApps(picked: readonly string[], templates: readonly Template[]): string[] {
  const count = new Map<string, number>();
  const first = new Map<string, number>();
  let i = 0;
  for (const id of picked) {
    const t = templates.find((x) => x.id === id);
    for (const a of t?.apps ?? []) {
      count.set(a.app, (count.get(a.app) ?? 0) + 1);
      if (!first.has(a.app)) first.set(a.app, i++);
    }
  }
  return [...count.keys()].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || (first.get(a) ?? 0) - (first.get(b) ?? 0));
}

/** Rules people often give every agent; a tap adds the line. */
export const RULE_IDEAS: string[] = [
  "Ask before sending anything in my name.",
  "Never spend money without asking me first.",
  "Keep my calendar clear before 10am.",
  "Use British English.",
  "When you're stuck, ask me instead of guessing.",
  "Put finished work in a short summary with links.",
];

/** Adds a rule as its own line, once. */
export function addRule(rules: string, rule: string): string {
  const lines = rules.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.includes(rule)) return rules;
  return [...lines, rule].join("\n");
}

export const hasRule = (rules: string, rule: string): boolean => rules.split("\n").some((l) => l.trim() === rule);

/** A few first asks for the Chief of Staff, from the hires (their own starters) and the focus. */
export function firstAsks(picked: readonly string[], focus: readonly string[], templates: readonly Template[]): string[] {
  const out: string[] = [];
  const push = (s: string | undefined) => s && !out.includes(s) && out.push(s);
  const starter = (id: string) => templates.find((t) => t.id === id)?.starters[0];
  // Two from the hires, then the studios', then the other hires', with the introduction last.
  for (const id of picked.slice(0, 2)) push(starter(id));
  if (focus.includes("design")) push("Have the UI Studio design a clean landing page for my project");
  if (focus.includes("video")) push("Have the Media Studio make a 20-second teaser for my project");
  for (const id of picked.slice(2)) push(starter(id));
  return [...out.slice(0, 3), "Introduce the team and tell me what each of you can do for me"];
}

/** The first name in what the user typed, for "Call me". */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? "";

/** The page's own time zone, when it says one. */
export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {
    return "";
  }
}

/** "Adi, Rhea and Sam", for the rail's answers. */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
