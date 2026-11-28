// The shared contract (Stage 1 design, "Shared contract") as TypeScript types. Pure types: no
// React, Three.js or DOM. Field names are what the backend sends on the wire.

import type { CallCardData } from "../calls/types";
import type { SkillCardData } from "../skills/types";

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
  /** The department (studio) a resident works in: it sits in that studio's tower, not in the HQ. */
  departmentId?: string | null;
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

/** An image the agent showed, served by `GET /agents/{id}/images/{name}`. */
export type ImageRef = { name: string; mime: string };

/** A file the user attached in a chat; `id` names it for `GET …/files/{id}`. */
export type FileRef = { id: string; name: string; mime: string; size: number };

/** `via: "voice"`: the voice passed it on (voice mode). */
export type ChatMessage = { id: string; role: "user" | "agent"; text: string; streaming: boolean; ts: number; images?: ImageRef[]; files?: FileRef[]; via?: string };

/** `card`: a table, chart, choice or form the agent put in the chat with the `polly-ui` tools. */
/** `call`: a voice call's start or end in the chat (voice mode). */
export type ActivityKind = "tool" | "plan" | "thought" | "file" | "card" | "call";
export type ActivityStatus = "pending" | "running" | "done" | "failed";
export type Activity = {
  id: string;
  kind: ActivityKind;
  title: string;
  status: ActivityStatus;
  detail: string;
  files: string[];
  ts: number;
  /** For a tool step: the kind of tool, as the harness says (read, edit, search, execute...), or "". */
  tool?: string;
  /** An edit step's files, both sides (`old` null for a new file), clipped (`truncated`). */
  diffs?: FileDiff[];
  /** A shell step's command and what it printed (`truncated` when the output was cut). */
  command?: string;
  output?: string;
  truncated?: boolean;
  /** Where a read or search step looked. */
  locations?: { path: string; line: number | null }[];
  /** The tool's raw input, when the harness sent it. */
  input?: unknown;
  /** A plan's entries, as ACP gives them. */
  entries?: PlanItem[];
  /** A `card` step's card. */
  card?: Card | null;
  /** A `call` entry: `title` is "started" or "ended"; the end one has the length and the lines. */
  minutes?: number | null;
  lines?: CallLine[];
};

/** One line of a voice call: what the boss said or what the voice said. */
export type CallLine = { role: "you" | "agent"; text: string; ts: number };

export type FileDiff = { path: string; old: string | null; new: string; truncated: boolean };
export type PlanItem = { content: string; status: "pending" | "in_progress" | "completed" | string; priority: "high" | "medium" | "low" | string };

/** What the `polly-ui` tools put in the chat (backend `ui/cards.py`). Asks carry an `askId` and,
 *  once answered, the `answer`. */
export type Card =
  | { type: "table"; title: string; note: string; columns: string[]; rows: (string | number | boolean | null)[][] }
  | { type: "chart"; chart: "bar" | "line" | "donut"; title: string; note: string; labels: string[]; series: { name: string; values: number[] }[]; unit: string }
  | { type: "choice"; title: string; note: string; options: string[]; multiple: boolean; askId?: string; answer: string | string[] | null }
  | { type: "form"; title: string; note: string; fields: FormField[]; submit: string; askId?: string; answer: Record<string, string | number | boolean> | string | null }
  /** A team the Chief of Staff proposes (teams/TeamProposalCard.tsx). */
  | { type: "team_proposal"; title: string; note: string; proposalId: string; status?: "pending" | "approved" | "declined"; teamId?: string | null; people?: { name: string; role: string; title: string }[] }
  /** A phone call an agent placed (calls/CallCard.tsx). */
  | CallCardData
  /** A skill an agent wrote (skills/SkillCard.tsx). */
  | SkillCardData;

export type FormField = { label: string; type: "text" | "longtext" | "number" | "select" | "toggle"; required: boolean; options?: string[]; default?: string | number | boolean };

export type ApprovalOption = { id: string; label: string; kind: string };
export type Approval = { id: string; agentId: string; title: string; detail: string; options: ApprovalOption[]; ts: number };
export type Decision = "allow" | "deny";

export type Transcript = { messages: ChatMessage[]; activities: Activity[]; files: string[]; approvals: Approval[] };

export type ProviderInfo = { id: string; name: string; keysUrl: string; prefix: string };

export type HarnessStatus = {
  id: string;
  name: string;
  installed: boolean;
  path: string | null;
  command: string[];
  docs: string;
  /** The account it signs in with ("Claude plan: Pro, Max..."), "" for none, and the command for it. */
  account?: string;
  signIn?: string;
  /** API-key providers it can think with instead. */
  providers?: ProviderInfo[];
  /** The command that installs it. */
  install?: string;
};

export type HarnessAuth = "account" | "key";
export type KeyState = { hasKey: boolean; source: "env" | "file" | null };

/** The office's one harness (every agent runs on it), how it signs in, and its model and effort. */
export type HarnessSetup = {
  harness: string;
  installed: boolean;
  auth: HarnessAuth;
  provider: string;
  keys: Record<string, KeyState>;
  /** "auto" or a model the harness offers (or takes by name). */
  model: string;
  effort: string;
  /** Null until the harness has been started once. */
  models: ConfigChoice[] | null;
  efforts: ConfigChoice[];
  setupDone: boolean;
  ready: boolean;
  problem: string;
};

export type HarnessSetupPatch = Partial<Pick<HarnessSetup, "harness" | "auth" | "provider" | "model" | "effort" | "setupDone">> & { apiKey?: string };

/** How agents answer (told to every agent), and what the chat shows under a reply once it is done. */
export type AnswerStyle = { words: "simple" | "technical"; length: "short" | "balanced" | "detailed"; steps: boolean; thinking: boolean };

/** The owner: their name, what agents call them, what they do and their rules for every agent. */
export type Profile = {
  name: string;
  callMe: string;
  work: string;
  focus: string[];
  about: string;
  timezone: string;
  rules: string;
  avatar: string;
};

export type HarnessAccount = { known: boolean; signedIn: boolean; plan: string };
export type HarnessCheck = { ok: boolean; problem: string; setup: HarnessSetup; account: HarnessAccount };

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
  /** The office's harness setup, once read. */
  setup?: HarnessSetup | null;
  /** How agents answer, once read. */
  answers?: AnswerStyle | null;
  /** The owner's profile (told to every agent), once read. */
  profile?: Profile | null;
};
