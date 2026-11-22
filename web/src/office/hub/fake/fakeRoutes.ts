// The backend routes the demo needs (no backend connected), answered from memory: the marketplace
// and hiring, changing an agent, memory, apps and grants. Shapes match the real routes, so the
// screens cannot tell the difference.

import type { App, Grant, Level } from "../../apps/types";
import rawCatalog from "../../marketplace/catalog.json";
import type { Catalog, Hire, Hired } from "../../marketplace/types";
import type { Entry, Memory, Source } from "../../memory/types";
import type { FakeSpaces } from "../../spaces/fake/fakeSpaces";
import type { Agent, AgentPatch } from "../contract";

const CATALOG = rawCatalog as unknown as Catalog;

const AGENT_SECTIONS: [string, string, string][] = [
  ["facts", "Facts and decisions", "What is true and what was decided."],
  ["lessons", "Lessons learned", "What worked, what did not, and what the user corrected."],
  ["about", "About you", "What it learned about the user and their world for its job: preferences, people, routines."],
  ["avoid", "Avoid", "What not to do again. Only from the user."],
  ["threads", "Open threads", "What it is in the middle of or waiting on."],
];
const OFFICE_SECTIONS: [string, string, string][] = [
  ["about", "About the user", "Basics every agent should know: name, time zone, home city, work hours, how to address them."],
  ["facts", "Office facts and decisions", "Decisions that hold for everyone."],
  ["people", "Who does what", "Which agent handles what, and how the user likes to work with each."],
  ["lessons", "Lessons for everyone", "What every agent should learn from."],
];

export class FakeError extends Error {}

type Deps = {
  agents: Map<string, Agent>;
  add(a: Partial<Agent> & { id: string; name: string }): Agent;
  patch(id: string, changes: Partial<Agent>): void;
  remove(id: string): void;
  emit(e: { type: "agent.created"; agent: Agent } | { type: "memory.updated"; scope: string }): void;
  uid(prefix: string): string;
  /** The demo's spaces (office/spaces/fake). */
  spaces: FakeSpaces;
};

export function createFakeRoutes(d: Deps) {
  const memory = new Map<string, Entry[]>();
  const journal = new Map<string, { day: string; lines: string[] }[]>();
  const grants: Grant[] = [];
  const now = () => Date.now() / 1000;

  const memoryOf = (scope: string): Memory => {
    const entries = memory.get(scope) ?? [];
    const specs = scope === "office" ? OFFICE_SECTIONS : AGENT_SECTIONS;
    return {
      scope,
      path: `~/Library/Application Support/Polly/memory/${scope}`,
      sections: specs.map(([key, title, hint]) => ({
        key,
        title,
        hint,
        entries: entries.filter((e) => e.section === key).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt),
      })),
      journal: journal.get(scope) ?? [],
    };
  };
  const logOffice = (line: string) => {
    const day = new Date().toISOString().slice(0, 10);
    const time = new Date().toTimeString().slice(0, 5);
    const days = journal.get("office") ?? [];
    const today = days.find((x) => x.day === day) ?? { day, lines: [] };
    if (!days.includes(today)) days.unshift(today);
    today.lines.push(`${time} ${line}`);
    journal.set("office", days);
  };
  const changedMemory = (scope: string) => d.emit({ type: "memory.updated", scope });

  const hire = (templateId: string, body: Hire): Hired => {
    const t = CATALOG.templates.find((x) => x.id === templateId);
    if (!t) throw new FakeError("There is no such agent in the marketplace.");
    const level = Math.max(1, ...[...d.agents.values()].filter((a) => a.role !== "chief").map((a) => a.desk.level));
    const onLevel = [...d.agents.values()].filter((a) => a.desk.level === level).length;
    const agent = d.add({
      id: d.uid("agent"),
      name: (body.name ?? t.name).trim() || t.name,
      appearance: body.look ?? t.look,
      harness: body.harness ?? (t.harnessHint === "code" ? "claude-code" : "kiro"),
      desk: onLevel >= 8 ? { level: level + 1, index: 0 } : { level, index: onLevel },
      title: t.title,
      profile: structuredClone(t.profile),
      starters: [...t.starters],
      access: { ...t.computer },
      banner: { color: t.accent, pattern: t.pattern },
      templateId: t.id,
      templateVersion: t.version,
      edited: [],
    });
    d.emit({ type: "agent.created", agent });
    const chosen = new Set(body.apps ?? t.apps.map((a) => a.app));
    for (const a of t.apps) {
      if (chosen.has(a.app)) grants.push({ id: d.uid("grant"), subject: { kind: "agent", id: agent.id }, app: a.app, level: a.level, scope: "always", createdAt: now() });
    }
    logOffice(`${agent.name}, the ${t.title}, joined the office.`);
    const schedules = body.schedules ?? t.schedules.flatMap((r, i) => (r.on ? [i] : []));
    return { agent, toLink: t.apps.filter((a) => chosen.has(a.app)).map((a) => a.app), schedules: schedules.length };
  };

  return async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const [route, query = ""] = path.split("?");
    const parts = route.split("/").filter(Boolean).map(decodeURIComponent);
    const answer = (value: unknown) => value as T;

    if (parts[0] === "spaces" || parts[0] === "space-screens") {
      const out = d.spaces.request(method, parts, body);
      if (out !== undefined) return answer(out);
    }

    if (parts[0] === "marketplace") {
      if (method === "GET" && parts.length === 1) return answer({ templates: CATALOG.templates, categories: CATALOG.categories });
      if (method === "GET" && parts[1] === "hired") {
        const out: Record<string, string[]> = {};
        for (const a of d.agents.values()) if (a.templateId) (out[a.templateId] ??= []).push(a.id);
        return answer(out);
      }
      if (method === "POST" && parts[2] === "hire") return answer(hire(parts[1], (body ?? {}) as Hire));
    }

    if (parts[0] === "agents" && parts.length === 2) {
      const agent = d.agents.get(parts[1]);
      if (!agent) throw new FakeError("There is no such agent.");
      if (method === "PATCH") {
        d.patch(agent.id, body as AgentPatch);
        return answer(d.agents.get(agent.id));
      }
      if (method === "DELETE") {
        if (agent.role === "chief") throw new FakeError("The Chief of Staff stays.");
        d.remove(agent.id);
        memory.delete(agent.id);
        // Its space goes with it, as in the backend.
        if (d.spaces.get(agent.id)) d.spaces.request("DELETE", ["spaces", agent.id], undefined);
        logOffice(`${agent.name} left the office.`);
        return answer(null);
      }
    }

    if (parts[0] === "memory" && parts[1]) {
      const scope = parts[1];
      const list = memory.get(scope) ?? [];
      if (method === "GET" && parts.length === 2) return answer(memoryOf(scope));
      if (method === "DELETE" && parts.length === 2) {
        memory.delete(scope);
        journal.delete(scope);
        changedMemory(scope);
        return answer({ ok: true });
      }
      if (method === "POST" && parts[2] === "reveal") return answer({ path: memoryOf(scope).path });
      if (parts[2] === "entries") {
        if (method === "POST") {
          const b = body as { section: string; text: string; pinned?: boolean; source?: Source };
          if (b.section === "avoid" && b.source && b.source !== "user") throw new FakeError("Only the user can say what to avoid.");
          const entry: Entry = { id: d.uid("m"), section: b.section, text: b.text.trim(), source: b.source ?? "user", pinned: !!b.pinned, by: "user", createdAt: now() };
          memory.set(scope, [...list, entry]);
          changedMemory(scope);
          return answer(entry);
        }
        const entry = list.find((e) => e.id === parts[3]);
        if (!entry) throw new FakeError("There is no such entry.");
        if (method === "PATCH") {
          const b = body as Partial<Pick<Entry, "text" | "pinned" | "section">>;
          Object.assign(entry, Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined && v !== null)));
          changedMemory(scope);
          return answer(entry);
        }
        if (method === "DELETE") {
          memory.set(scope, list.filter((e) => e !== entry));
          changedMemory(scope);
          return answer({ ok: true });
        }
      }
    }

    if (method === "GET" && route === "/apps") {
      const apps: App[] = (CATALOG.apps ?? []).map((a) => ({ slug: a.slug, name: a.name, state: "not_linked", account: null, error: null, linkUrl: null, opened: false, group: a.group }) as App);
      return answer(apps);
    }
    if (route === "/grants") {
      if (method === "GET") return answer({ grants, once: [] });
      if (method === "POST") {
        const b = body as { subject: Grant["subject"]; app: string; level: Level };
        const old = grants.findIndex((g) => g.subject.id === b.subject.id && g.app === b.app);
        if (old >= 0) grants.splice(old, 1);
        const g: Grant = { id: d.uid("grant"), subject: b.subject, app: b.app, level: b.level, scope: "always", createdAt: now() };
        grants.push(g);
        return answer(g);
      }
    }
    if (method === "DELETE" && parts[0] === "grants" && parts[1]) {
      const i = grants.findIndex((g) => g.id === parts[1]);
      if (i >= 0) grants.splice(i, 1);
      return answer(null);
    }
    if (method === "GET" && route === "/harnesses") {
      return answer(
        [
          ["claude-code", "Claude Code"],
          ["codex", "Codex CLI"],
          ["kiro", "Kiro CLI"],
          ["gemini", "Gemini CLI"],
        ].map(([id, name]) => ({ id, name, installed: true, path: null, command: [], docs: "" })),
      );
    }
    void query;
    throw new FakeError("The demo cannot do that. Connect Polly's backend.");
  };
}
