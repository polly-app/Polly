// A stand-in for Stage 1's agent store, shaped like the shared agent record. DELETE AT MERGE (or
// keep only for the plain-browser demo): the real store lives in `office/agents/`.

import type { AgentState } from "../types";

export type FakeAgent = {
  id: string;
  name: string;
  appearance: string;
  harness: string;
  instructions: string;
  role: "chief" | "lead" | "member";
  teamId: string | null;
  desk: { level: number; index: number } | null;
  state: AgentState;
  currentTask: string;
};

export type AgentEvent = { type: "agent.created" | "agent.updated"; agent: FakeAgent } | { type: "agent.removed"; agentId: string };

export function createFakeAgents(emit: (event: AgentEvent) => void) {
  const agents = new Map<string, FakeAgent>();
  let next = 1;
  return {
    list: (): FakeAgent[] => [...agents.values()],
    get: (id: string) => agents.get(id),
    create(spec: Omit<FakeAgent, "id" | "state" | "currentTask" | "appearance" | "instructions">): FakeAgent {
      const agent: FakeAgent = { ...spec, id: `fake-agent-${next++}`, appearance: "", instructions: "", state: "idle", currentTask: "" };
      agents.set(agent.id, agent);
      emit({ type: "agent.created", agent });
      return agent;
    },
    setState(id: string, state: AgentState, currentTask = "") {
      const agent = agents.get(id);
      if (!agent || (agent.state === state && agent.currentTask === currentTask)) return;
      const updated = { ...agent, state, currentTask };
      agents.set(id, updated);
      emit({ type: "agent.updated", agent: updated });
    },
    remove(id: string) {
      if (agents.delete(id)) emit({ type: "agent.removed", agentId: id });
    },
  };
}
