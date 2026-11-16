// The shared contract (Stage 1 design, "Shared contract") as TypeScript types. Pure types: no
// React, Three.js or DOM. Field names are what the backend sends on the wire.

export type AgentRole = "chief" | "lead" | "member";
export type AgentState = "idle" | "working" | "needs_you" | "stuck" | "offline";

/** Floor level (1 to 25) and the 0-based index of the desk on that floor. */
export type AgentDesk = { level: number; index: number };

export type AgentRecord = {
  id: string;
  name: string;
  /** Character id from characters/catalog.ts. */
  appearance: string;
  /** Harness id from the backend catalog. */
  harness: string;
  instructions: string;
  role: AgentRole;
  teamId: string | null;
  desk: AgentDesk;
  state: AgentState;
  /** One line; empty when there is none. */
  currentTask: string;
  /** Why the agent is stuck or offline; empty otherwise. */
  stateDetail?: string;
};

export type NewAgent = {
  name: string;
  harness: string;
  appearance?: string;
  instructions?: string;
  role?: AgentRole;
  teamId?: string | null;
  desk?: AgentDesk;
};

export type AgentPatch = Partial<Pick<AgentRecord, "name" | "appearance" | "instructions" | "role" | "teamId" | "desk">>;

export type ChatMessage = { id: string; role: "user" | "agent"; text: string; streaming: boolean; ts: number };

export type ActivityKind = "tool" | "plan" | "thought" | "file";
export type ActivityStatus = "pending" | "running" | "done" | "failed";
export type Activity = {
  id: string;
  kind: ActivityKind;
  title: string;
  status: ActivityStatus;
  detail: string;
  files: string[];
  ts: number;
};

export type ApprovalOption = { id: string; label: string; kind: string };
export type Approval = { id: string; agentId: string; title: string; detail: string; options: ApprovalOption[]; ts: number };
export type Decision = "allow" | "deny";

export type Transcript = { messages: ChatMessage[]; activities: Activity[]; files: string[]; approvals: Approval[] };

export type HarnessStatus = { id: string; name: string; installed: boolean; path: string | null; command: string[]; docs: string };

/** Everything the backend sends over `/ws`. Stage 3 adds `team.*` and `task.*`. */
export type AgentEvent =
  | { type: "hello"; agents: AgentRecord[]; approvals: Approval[] }
  | { type: "agent.created"; agent: AgentRecord }
  | { type: "agent.updated"; agent: AgentRecord }
  | { type: "agent.removed"; id: string }
  | { type: "agent.message"; agentId: string; message: ChatMessage }
  | { type: "agent.activity"; agentId: string; activity: Activity }
  | { type: "approval.requested"; approval: Approval }
  | { type: "approval.resolved"; id: string; agentId: string; decision: Decision | "cancelled" };

export type Connection = "disconnected" | "connecting" | "connected";

export type Conversation = { messages: ChatMessage[]; activities: Activity[]; loaded: boolean };

export type AgentStoreState = {
  connection: Connection;
  /** True once the backend has answered at least once: the office then shows the real staff. */
  everConnected: boolean;
  agents: AgentRecord[];
  approvals: Approval[];
  conversations: Record<string, Conversation>;
  harnesses: HarnessStatus[];
};
