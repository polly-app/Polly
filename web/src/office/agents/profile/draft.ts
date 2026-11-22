// The profile page edits one draft of the agent; the save bar shows what changed and saves it all
// at once. Pure: no React, no network.

import type { Agent, AgentPatch, AgentProfile, Banner, ComputerAccess } from "../../hub/contract";
import type { Template } from "../../marketplace/types";

export type Draft = {
  name: string;
  title: string;
  appearance: string;
  instructions: string;
  profile: AgentProfile;
  starters: string[];
  banner: Banner;
  access: ComputerAccess;
};

/** The template parts a user can take back ("Use Polly's version"), by the `edited` key. */
export type Part = "title" | "summary" | "howItWorks" | "always" | "never" | "helpers" | "askUser" | "starters";

export const EMPTY_PROFILE: AgentProfile = { summary: "", howItWorks: [], always: [], never: [], helpers: [], askUser: "" };
export const DEFAULT_ACCESS: ComputerAccess = { cloud: true, browser: "off", desktop: "off" };

export function draftOf(agent: Agent, banner: Banner): Draft {
  return {
    name: agent.name,
    title: agent.title ?? "",
    appearance: agent.appearance,
    instructions: agent.instructions ?? "",
    profile: { ...EMPTY_PROFILE, ...(agent.profile ?? {}) },
    starters: agent.starters ?? [],
    banner: agent.banner ?? banner,
    access: { ...DEFAULT_ACCESS, ...(agent.access ?? {}) },
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What a part of the draft is, for comparing with the template. */
export function partValue(d: Draft, part: Part): unknown {
  if (part === "title") return d.title;
  if (part === "starters") return d.starters;
  return d.profile[part];
}

export function templateValue(t: Template, part: Part): unknown {
  if (part === "title") return t.title;
  if (part === "starters") return t.starters;
  return t.profile[part];
}

const PARTS: Part[] = ["title", "summary", "howItWorks", "always", "never", "helpers", "askUser", "starters"];

/** The labels of the parts that changed, for the save bar. */
export function changes(before: Draft, after: Draft): string[] {
  const out: string[] = [];
  if (before.name !== after.name) out.push("Name");
  if (before.title !== after.title) out.push("Title");
  if (before.appearance !== after.appearance) out.push("Look");
  if (!same(before.banner, after.banner)) out.push("Colour and pattern");
  if (before.profile.summary !== after.profile.summary) out.push("Summary");
  if (!same(before.profile.howItWorks, after.profile.howItWorks)) out.push("How it works");
  if (!same(before.profile.always, after.profile.always)) out.push("Always");
  if (!same(before.profile.never, after.profile.never)) out.push("Never");
  if (!same(before.profile.helpers, after.profile.helpers)) out.push("Asks for help");
  if (before.profile.askUser !== after.profile.askUser) out.push("When to ask you");
  if (before.instructions !== after.instructions) out.push("Extra instructions");
  if (!same(before.starters, after.starters)) out.push("Starters");
  if (!same(before.access, after.access)) out.push("Computer access");
  return out;
}

/** The patch that saves `after`, with `edited` naming every template part that now differs. */
export function patchOf(after: Draft, template: Template | undefined, lists = true): AgentPatch {
  const clean = (xs: string[]) => (lists ? xs.map((x) => x.trim()).filter(Boolean) : xs);
  const profile: AgentProfile = {
    ...after.profile,
    summary: after.profile.summary.trim(),
    askUser: after.profile.askUser.trim(),
    howItWorks: clean(after.profile.howItWorks),
    always: clean(after.profile.always),
    never: clean(after.profile.never),
    helpers: after.profile.helpers.filter((h) => h.who.trim()).map((h) => ({ who: h.who.trim(), when: h.when.trim() })),
  };
  const saved: Draft = { ...after, title: after.title.trim(), profile, starters: clean(after.starters) };
  const patch: AgentPatch = {
    name: saved.name.trim() || after.name,
    title: saved.title,
    appearance: saved.appearance,
    instructions: saved.instructions,
    profile,
    starters: saved.starters,
    banner: saved.banner,
    access: saved.access,
  };
  if (template) patch.edited = PARTS.filter((p) => !same(partValue(saved, p), templateValue(template, p)));
  return patch;
}

/** The draft with one part put back to the template's. */
export function takeTemplate(d: Draft, t: Template, part: Part): Draft {
  if (part === "title") return { ...d, title: t.title };
  if (part === "starters") return { ...d, starters: [...t.starters] };
  return { ...d, profile: { ...d.profile, [part]: structuredClone(t.profile[part]) } };
}

/** True when the part differs from the template's. */
export const differs = (d: Draft, t: Template | undefined, part: Part): boolean => !!t && !same(partValue(d, part), templateValue(t, part));
