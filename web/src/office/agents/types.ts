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
  /** The user's choices among the harness's settings (model, reasoning, mode), by option id. */
  options?: Record<string, string | boolean>;
  /** The folder the user chose for the agent to work in; "" when it works in a folder of its own. */
  folder?: string;
  /** The folder it works in now, whichever it is (its own, or the chosen one). */
  workFolder?: string;
};

/** Where new agents work ("" for a folder of their own) and the folders chosen lately. */
export type FolderSettings = { defaultFolder: string; recentFolders: string[] };

/** One choice of a select setting, in the harness's own group ("Anthropic") when it has one. */
export type ConfigChoice = { value: string; name: string; description: string; group: string };
/**
 * A session setting as the harness offers it over ACP. `category` is ACP's hint: "model",
 * "thought_level" (reasoning), "mode", "model_config", or another word.
 */
export type ConfigOption = {
  id: string;
  name: string;
  description: string;
  category: string;
  kind: "select" | "boolean";
  value: string | boolean;
  choices: ConfigChoice[];
};
/** `options` is null while not known (no session has reported them since the backend started). */
export type AgentOptions = { harness: string; options: ConfigOption[] | null };

export type NewAgent = {
  name: string;
  harness: string;
  appearance?: string;
  instructions?: string;
  role?: AgentRole;
  teamId?: string | null;
  desk?: AgentDesk;
  /** A folder to work in; "" for a folder of its own; left out for the default in Settings. */
  folder?: string;
};

export type AgentPatch = Partial<Pick<AgentRecord, "name" | "appearance" | "instructions" | "role" | "teamId" | "desk" | "harness" | "folder">>;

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
  | { type: "agent.cleared"; agentId: string }
  | { type: "agent.options"; agentId: string; options: ConfigOption[] | null }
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
  /** Each agent's session settings, once read (or reported by its session). */
  options: Record<string, ConfigOption[]>;
  /** Where new agents work and the recent folders, once read. */
  folders?: FolderSettings | null;
};
