// The built-in fake: what the tablet runs on when no backend answers (a plain browser). It keeps
// agents, chat and approvals in memory and plays a few scripted replies. Delete this folder when
// Stage 1's agent store lands; `hubStore.ts` is the only importer.

import type { Agent, Approval, ChatMessage, HubEvent, HubSource, VoiceSettings } from "../contract";

// The office's demo roster (interior/roster.ts), so the cards match the people on the floors.
const DEMO: [string, string, string][] = [
  ["agent-ava", "Ava", "kiro"],
  ["agent-ben", "Ben", "claude-code"],
  ["agent-cleo", "Cleo", "codex"],
  ["agent-dev", "Dev", "kiro"],
  ["agent-eli", "Eli", "gemini-cli"],
  ["agent-fay", "Fay", "opencode"],
  ["agent-gus", "Gus", "claude-code"],
  ["agent-hal", "Hal", "goose"],
];
const NAMES = ["Rhea", "Milo", "Nora", "Theo", "Iris", "Omar", "Lena", "Kai"];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let counter = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${++counter}`;

export function createFakeSource(speed = 1): HubSource {
  const agents = new Map<string, Agent>();
  const messages = new Map<string, ChatMessage[]>();
  const approvals = new Map<string, { approval: Approval; done(decision: string, text?: string): void }>();
  let emit: (e: HubEvent) => void = () => undefined;
  let voice: VoiceSettings = { hasKey: false, source: null, model: "gemini-3.1-flash-live-preview", voiceName: "Aoede" };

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
    if (agent.role === "chief") {
      const hire = /\bhire\b(?: me)?(?: an?| the)?\s+([a-z][a-z -]{2,40})/i.exec(text);
      if (hire) {
        const role = hire[1].replace(/[ .!?]+$/, "");
        const taken = new Set([...agents.values()].map((a) => a.name));
        const name = NAMES.find((n) => !taken.has(n)) ?? `Agent ${agents.size}`;
        const hired = add({ id: uid("agent"), name, harness: "kiro", instructions: `You are the team's ${role}.`, desk: { level: 2, index: 0 } });
        emit({ type: "agent.created", agent: hired });
        await say(agent.id, `Done. ${name} is your new ${role} and has a desk. Brief them any time.`);
      } else {
        await say(agent.id, 'This is the built-in demo (no backend is connected), so I am running on a script. Try "hire me a researcher".');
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
  DEMO.forEach(([id, name, harness], index) => add({ id, name, harness, desk: { level: 1, index } }));

  const seed = async () => {
    patch("agent-ava", { state: "working", currentTask: "Process this morning's refund queue" });
    patch("agent-dev", { state: "working", currentTask: "Write the competitor report" });
    void ask("agent-ava", { kind: "approval", title: "Send the refund email to 3 customers?", detail: "Orders 1042, 1057 and 1063. Total refund: $148.20." }).then(async ({ decision }) => {
      patch("agent-ava", { state: "working" });
      await say("agent-ava", decision === "allow" ? "Refund emails sent." : "Okay, holding the refunds.");
      patch("agent-ava", { state: "idle", currentTask: "" });
    });
    void ask("agent-dev", { kind: "question", title: "Which competitors should the report cover?", detail: "I have five candidates; I can cover three in depth." }).then(async ({ text }) => {
      patch("agent-dev", { state: "working" });
      await say("agent-dev", `Got it, covering: ${text || "my top three"}.`);
      patch("agent-dev", { state: "idle", currentTask: "" });
    });
  };

  return {
    kind: "fake",
    async start(handlers) {
      emit = handlers.event;
      await seed();
      handlers.snapshot({ agents: [...agents.values()], approvals: [...approvals.values()].map((a) => a.approval) });
      handlers.online(true);
    },
    stop() {
      emit = () => undefined;
    },
    history: async (id) => [...(messages.get(id) ?? [])],
    async send(id, text) {
      const agent = agents.get(id);
      if (!agent) throw new Error("no such agent");
      const m: ChatMessage = { id: uid("m"), agentId: id, role: "user", text, done: true };
      messages.get(id)?.push(m);
      emit({ type: "agent.message", agentId: id, messageId: m.id, role: "user", text, done: true });
      void turn(agent, text);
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
  };
}
