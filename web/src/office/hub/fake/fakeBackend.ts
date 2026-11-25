// The built-in fake: what the tablet runs on when no backend answers (a plain browser). It keeps
// agents, chat and approvals in memory and plays a few scripted replies. The office starts with
// only the Chief of Staff; people are hired from the marketplace (`fakeRoutes.ts`).

import type { FileRef } from "../../agents/types";
import type { Agent, Approval, ChatMessage, HubEvent, HubSource, VoiceSettings } from "../contract";
import rawCatalog from "../../marketplace/catalog.json";
import type { Catalog, Hired } from "../../marketplace/types";
import { demoBoard } from "../../spaces/fake/demoPages";
import { createFakeSpaces } from "../../spaces/fake/fakeSpaces";
import { createFakeRoutes } from "./fakeRoutes";

const CATALOG = rawCatalog as unknown as Catalog;

const NAMES = ["Rhea", "Milo", "Nora", "Theo", "Iris", "Omar", "Lena", "Kai"];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let counter = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${++counter}`;

export function createFakeSource(speed = 1): HubSource {
  const agents = new Map<string, Agent>();
  const messages = new Map<string, ChatMessage[]>();
  // Files attached in the demo, kept in the page.
  const kept = new Map<string, { ref: FileRef; blob: Blob }>();
  const approvals = new Map<string, { approval: Approval; done(decision: string, text?: string): void }>();
  let emit: (e: HubEvent) => void = () => undefined;
  let voice: VoiceSettings = { hasKey: false, source: null, model: "gemini-3.1-flash-live-preview", voiceName: "Aoede" };
  const spaces = createFakeSpaces((e) => emit(e));
  /** Asked for a space, a dashboard, a tracker or a report: the demo's agents make or change theirs. */
  const spaceTurn = async (agent: Agent, text: string) => {
    const mine = spaces.mainOf(agent.id);
    if (!mine) {
      spaces.write(agent.id, "agent", demoBoard(agent.role === "chief" ? "Chief" : agent.name, text, 1), agent.id, { note: "Made my board." });
      await say(agent.id, "I made my space: a board with two numbers and a chart. Open it with the Space button above, and ask me for changes here.");
      return;
    }
    const count = Number(/data-stat="Requests">(\d+)</.exec(mine.html)?.[1] ?? "0") + 1;
    const safe = text.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c] ?? c);
    let html = mine.html.replace(/data-stat="Requests">\d+</, `data-stat="Requests">${count}<`).replace(/<p class="muted" id="last">[^<]*<\/p>/, `<p class="muted" id="last">Last asked: ${safe}</p>`);
    if (html === mine.html) html = mine.html.replace(/<\/h1>/, `</h1>\n<p class="muted" id="last">Last asked: ${safe}</p>`);
    spaces.write(agent.id, "agent", html, agent.id, { spaceId: mine.id, note: `Took in request ${count}.` });
    await say(agent.id, "Done. I changed my space with what you asked; it is in the card below.");
  };

  const add = (a: Partial<Agent> & { id: string; name: string }): Agent => {
    const agent: Agent = { appearance: "", harness: "", instructions: "", role: "member", teamId: null, desk: { level: 1, index: agents.size }, state: "idle", currentTask: "", ...a };
    agents.set(agent.id, agent);
    messages.set(agent.id, []);
    return agent;
  };
  const patch = (id: string, changes: Partial<Agent>) => {
    const a = agents.get(id);
    if (!a) return;
    const next = { ...a, ...changes };
    agents.set(id, next);
    emit({ type: "agent.updated", agent: next });
  };
  const say = async (agentId: string, text: string) => {
    const m: ChatMessage = { id: uid("m"), agentId, role: "agent", text: "", done: false };
    messages.get(agentId)?.push(m);
    const words = text.match(/\S+\s*/g) ?? [];
    for (let i = 0; i < words.length; i += 3) {
      const chunk = words.slice(i, i + 3).join("");
      m.text += chunk;
      emit({ type: "agent.message", agentId, messageId: m.id, role: "agent", text: chunk, done: false });
      await wait(40 * speed);
    }
    m.done = true;
    emit({ type: "agent.message", agentId, messageId: m.id, role: "agent", text: "", done: true });
  };
  const ask = (agentId: string, a: Pick<Approval, "kind" | "title" | "detail">): Promise<{ decision: string; text?: string }> =>
    new Promise((resolve) => {
      const approval: Approval = {
        id: uid("ap"),
        agentId,
        createdAt: Date.now() / 1000,
        options: a.kind === "approval" ? [{ id: "allow", label: "Allow", kind: "allow" }, { id: "deny", label: "Deny", kind: "deny" }] : [],
        ...a,
      };
      approvals.set(approval.id, { approval, done: (decision, text) => resolve({ decision, text }) });
      patch(agentId, { state: "needs_you" });
      emit({ type: "approval.requested", approval });
    });

  const turn = async (agent: Agent, text: string) => {
    patch(agent.id, { state: "working", currentTask: text.slice(0, 120) });
    await wait(400 * speed);
    if (/\b(space|dashboard|tracker|report|board)\b/i.test(text) && !/\bhire\b/i.test(text)) {
      await spaceTurn(agent, text);
    } else if (agent.role === "chief") {
      const hire = /\bhire\b(?: me)?(?: an?| the)?\s+([a-z][a-z -]{2,40})/i.exec(text);
      if (hire) {
        // A marketplace agent when one fits ("hire me a trip planner"), else someone new.
        const role = hire[1].replace(/[ .!?]+$/, "");
        const fit = CATALOG.templates.find((t) => t.title.toLowerCase().includes(role.toLowerCase()) || role.toLowerCase().includes(t.title.toLowerCase().split(" ")[0]));
        if (fit) {
          const { agent: hired } = await request<Hired>("POST", `/marketplace/${fit.id}/hire`, {});
          await say(agent.id, `Done. ${hired.name}, our new ${fit.title}, is at a desk with their apps and schedules set up. Open their profile to change anything.`);
        } else {
          const taken = new Set([...agents.values()].map((a) => a.name));
          const name = NAMES.find((n) => !taken.has(n)) ?? `Agent ${agents.size}`;
          const hired = add({ id: uid("agent"), name, harness: "kiro", instructions: `You are the team's ${role}.`, desk: { level: 2, index: 0 } });
          emit({ type: "agent.created", agent: hired });
          await say(agent.id, `Done. ${name} is your new ${role} and has a desk. Brief them any time.`);
        }
      } else {
        await say(agent.id, 'This is the built-in demo (no backend is connected), so I am running on a script. Try "hire me a trip planner", or open the Marketplace.');
      }
    } else if (/\b(deploy|delete|send|publish|pay)\b/i.test(text)) {
      const { decision } = await ask(agent.id, { kind: "approval", title: "Go ahead with this?", detail: text.slice(0, 200) });
      patch(agent.id, { state: "working" });
      await say(agent.id, decision === "allow" ? "Done." : "Understood, I will not do that.");
    } else {
      await say(agent.id, `On it. I will report back here when this is done: ${text.slice(0, 160)}`);
    }
    patch(agent.id, { state: "idle", currentTask: "" });
  };

  add({ id: "chief", name: "Chief of Staff", role: "chief", harness: "kiro", desk: { level: 27, index: 0 } });

  const request = createFakeRoutes({
    agents,
    add,
    patch,
    remove(id) {
      if (!agents.delete(id)) return;
      messages.delete(id);
      emit({ type: "agent.removed", agentId: id });
    },
    emit: (e) => emit(e),
    uid,
    spaces,
  });

  return {
    kind: "fake",
    async start(handlers) {
      emit = handlers.event;
      handlers.snapshot({ agents: [...agents.values()], approvals: [...approvals.values()].map((a) => a.approval) });
      handlers.online(true);
    },
    stop() {
      emit = () => undefined;
    },
    history: async (id) => [...(messages.get(id) ?? [])],
    async send(id, text, fileIds = []) {
      const agent = agents.get(id);
      if (!agent) throw new Error("no such agent");
      const files = fileIds.flatMap((f) => (kept.has(f) ? [kept.get(f)!.ref] : []));
      if (!text.trim() && !files.length) throw new Error("Write a message or attach a file.");
      const extra = files.length ? { files } : {};
      const m: ChatMessage = { id: uid("m"), agentId: id, role: "user", text, done: true, ...extra };
      messages.get(id)?.push(m);
      emit({ type: "agent.message", agentId: id, messageId: m.id, role: "user", text, done: true, ...extra });
      void turn(agent, text.trim() || `Look at ${files.map((f) => f.name).join(", ")}`);
    },
    async upload(_id, file) {
      await new Promise((r) => setTimeout(r, 350));
      const ref: FileRef = { id: uid("file"), name: file.name, mime: file.type || "application/octet-stream", size: file.size };
      kept.set(ref.id, { ref, blob: file });
      return ref;
    },
    async file(path) {
      const f = kept.get(decodeURIComponent(path.split("/").pop() ?? ""));
      if (!f) throw new Error("The demo has no such file.");
      return f.blob;
    },
    async cancel(id) {
      patch(id, { state: "idle", currentTask: "" });
    },
    async clear(id) {
      if (!agents.has(id)) throw new Error("no such agent");
      messages.set(id, []);
      for (const [key, entry] of approvals) if (entry.approval.agentId === id) approvals.delete(key);
      patch(id, { state: "idle", currentTask: "" });
      emit({ type: "agent.cleared", agentId: id });
    },
    async resolve(id, decision, text) {
      const entry = approvals.get(id);
      if (!entry) return;
      approvals.delete(id);
      emit({ type: "approval.resolved", approvalId: id, decision });
      entry.done(decision, text);
    },
    voiceSettings: async () => voice,
    async saveVoiceSettings(update) {
      voice = { ...voice, hasKey: update.apiKey === undefined ? voice.hasKey : update.apiKey !== "", source: update.apiKey ? "file" : voice.source, model: update.model ?? voice.model, voiceName: update.voiceName ?? voice.voiceName, provider: update.provider ?? voice.provider, project: update.project ?? voice.project, location: update.location ?? voice.location ?? "us-central1" };
      return voice;
    },
    voiceUrl: () => null,
    request,
  };
}
