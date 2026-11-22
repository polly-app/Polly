// The schedules API answered in memory, for a page with no backend: an agent hired from a template
// starts with the template's schedules that are on by default, any other agent with a couple of
// made-up ones; changes are kept until the page reloads. Nothing is sent to anyone.

import rawCatalog from "../marketplace/catalog.json";
import { timingOf } from "../marketplace/marketState";
import type { Template } from "../marketplace/types";
import type { SchedulesApi } from "./schedulesApi";
import { nextAfter, timing, tidy } from "./timing";
import type { Schedule, Timing } from "./types";

const secs = (ms: number) => ms / 1000;

/** The timing's latest slot before `now`, `skip` slots back (in ms). */
function slotBefore(s: Timing, now: number, skip = 0): number {
  const found: number[] = [];
  for (let t = nextAfter(s, now - 40 * 86_400_000); t !== null && t < now; t = nextAfter(s, t)) found.push(t);
  return found[found.length - 1 - skip] ?? now;
}

const TEMPLATES = (rawCatalog as unknown as { templates: Template[] }).templates;

/** The schedules a template hires with (those on by default), or null when there is no such template. */
export function templateSeed(agentId: string, templateId: string, now: number): Schedule[] | null {
  const template = TEMPLATES.find((t) => t.id === templateId);
  if (!template) return null;
  return template.schedules
    .filter((r) => r.on)
    .map((r, i) => {
      const s = tidy(timingOf(r));
      return {
        id: `demo-${agentId}-t${i + 1}`,
        agentId,
        name: r.name,
        message: r.message,
        timing: s,
        enabled: true,
        createdAt: secs(now) + i * 0.001,
        lastRunAt: null,
        nextRunAt: secs(nextAfter(s, now) ?? now),
        lastOutcome: null,
        lastDetail: "",
        source: "template" as const,
      };
    });
}

/** Two schedules an agent with no template shows in the demo the first time it is looked at. */
function demoSeed(agentId: string, name: string, now: number): Schedule[] {
  const morning = tidy(timing("weekdays", { at: "08:00" }));
  const weekly = tidy(timing("week", { days: [4], at: "16:00" }));
  const day = 86_400_000;
  return [
    {
      id: `demo-${agentId}-1`,
      agentId,
      name: "Morning inbox",
      message: "Triage my inbox: archive the noise, flag what needs me today, and draft replies for the rest.",
      timing: morning,
      enabled: true,
      createdAt: secs(now - 9 * day),
      lastRunAt: secs(slotBefore(morning, now)),
      nextRunAt: secs(nextAfter(morning, now) ?? now),
      lastOutcome: "sent",
      lastDetail: "",
      source: "template",
    },
    {
      id: `demo-${agentId}-2`,
      agentId,
      name: "Friday wrap-up",
      message: `Sum up what ${name} did this week and what is still open, in five lines or fewer.`,
      timing: weekly,
      enabled: true,
      createdAt: secs(now - 20 * day),
      lastRunAt: secs(slotBefore(weekly, now)),
      nextRunAt: secs(nextAfter(weekly, now) ?? now),
      lastOutcome: "skipped",
      lastDetail: `${name} was busy for 30 min, so this run was skipped.`,
      source: "user",
    },
  ];
}

let demoCount = 0;

/** The schedules API answered in memory, for a page with no backend. */
export function demoApi(nameOf: (agentId: string) => string = () => "The agent", templateOf: (agentId: string) => string | undefined = () => undefined): SchedulesApi {
  const all = new Map<string, Schedule>();
  const seeded = new Set<string>();
  const seed = (agentId: string) => {
    if (seeded.has(agentId)) return;
    seeded.add(agentId);
    const now = Date.now();
    const templateId = templateOf(agentId);
    const schedules = (templateId ? templateSeed(agentId, templateId, now) : null) ?? demoSeed(agentId, nameOf(agentId), now);
    for (const r of schedules) all.set(r.id, r);
  };
  const get = (id: string) => {
    const r = all.get(id);
    if (!r) throw new Error("That schedule is gone.");
    return r;
  };
  return {
    async list(agentId) {
      if (agentId) seed(agentId);
      return [...all.values()].filter((r) => !agentId || r.agentId === agentId).sort((a, b) => a.createdAt - b.createdAt);
    },
    async create(agentId, body) {
      seed(agentId);
      const s = tidy(body.timing);
      const now = Date.now();
      const enabled = body.enabled ?? true;
      const r: Schedule = {
        id: `demo-schedule-${++demoCount}`,
        agentId,
        name: body.name.trim(),
        message: body.message.trim(),
        timing: s,
        enabled,
        createdAt: secs(now),
        lastRunAt: null,
        nextRunAt: enabled ? secs(nextAfter(s, now) ?? now) : null,
        lastOutcome: null,
        lastDetail: "",
        source: body.source ?? "user",
      };
      all.set(r.id, r);
      return r;
    },
    async update(id, patch) {
      const old = get(id);
      const next: Schedule = { ...old, ...patch, timing: patch.timing ? tidy(patch.timing) : old.timing };
      if (patch.timing || (patch.enabled !== undefined && patch.enabled !== old.enabled)) {
        next.nextRunAt = next.enabled ? secs(nextAfter(next.timing, Date.now()) ?? Date.now()) : null;
      }
      all.set(id, next);
      return next;
    },
    async remove(id) {
      get(id);
      all.delete(id);
    },
    async run(id) {
      const r = { ...get(id), lastRunAt: secs(Date.now()), lastOutcome: "sent" as const, lastDetail: "" };
      all.set(id, r);
      return r;
    },
  };
}
