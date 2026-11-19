// The shared agent contract, as Stage 2 reads it (see the stage2-command-center spec). Stage 1
// owns the real types under `office/agents/`; when it merges, re-export them from here.

export type AgentRole = "chief" | "lead" | "member";
export type AgentState = "idle" | "working" | "needs_you" | "stuck" | "offline";

export type Agent = {
  id: string;
  name: string;
  /** A character id from the catalog, or "" to let the office pick one from the agent id. */
  appearance: string;
  harness: string;
  instructions: string;
  role: AgentRole;
  teamId: string | null;
  desk: { level: number; index: number };
  state: AgentState;
  currentTask: string;
  /** Why the agent is stuck or offline, in words the user can act on. */
  stateDetail?: string;
  /** The folder the user chose for it to work in; "" or missing for a folder of its own. */
  folder?: string;
  /** The folder it works in now. */
  workFolder?: string;
};

export type ApprovalOption = { id: string; label: string; kind: "allow" | "deny" | "other" };

/** Something an agent waits on the user for. A question has no options: it takes typed text. */
export type Approval = {
  id: string;
  agentId: string;
  kind: "approval" | "question";
  title: string;
  detail: string;
  options: ApprovalOption[];
  createdAt: number;
};

export type ChatMessage = { id: string; agentId: string; role: "user" | "agent"; text: string; done: boolean };

/** The `/ws` events this stage reads. Chunks of one streamed message share a `messageId`. */
export type HubEvent =
  | { type: "agent.created" | "agent.updated"; agent: Agent }
  | { type: "agent.removed"; agentId: string }
  /** The conversation was cleared: the agent starts afresh. */
  | { type: "agent.cleared"; agentId: string }
  | { type: "agent.message"; agentId: string; messageId: string; role: "user" | "agent"; text: string; done: boolean }
  | { type: "agent.activity"; agentId: string; text: string }
  | { type: "approval.requested"; approval: Approval }
  | { type: "approval.resolved"; approvalId: string; decision: string };

export type VoiceProvider = "gemini" | "vertex";
export type VoiceSettings = {
  hasKey: boolean;
  source: string | null;
  model: string;
  voiceName: string;
  /** Where Gemini Live runs: a Gemini API key, or a Google Cloud project (Vertex AI). */
  provider?: VoiceProvider;
  project?: string;
  location?: string;
  /** Vertex: a Google Cloud sign-in was found on this Mac. */
  signedIn?: boolean;
  /** A voice call can start. Older backends leave it out; `hasKey` stands in. */
  ready?: boolean;
};
export type VoiceSettingsUpdate = { apiKey?: string; model?: string; voiceName?: string; provider?: VoiceProvider; project?: string; location?: string };

export type Snapshot = { agents: Agent[]; approvals: Approval[] };

/** Where the tablet's data comes from: the backend, or the built-in fake when none answers. */
export type HubSource = {
  kind: "backend" | "fake";
  /** Loads the first snapshot and starts the event stream. `snapshot` fires again after a reconnect. */
  start(handlers: { event(e: HubEvent): void; snapshot(s: Snapshot): void; online(up: boolean): void }): Promise<void>;
  stop(): void;
  history(agentId: string): Promise<ChatMessage[]>;
  send(agentId: string, text: string): Promise<void>;
  cancel(agentId: string): Promise<void>;
  /** Empties the conversation; the agent forgets it and starts afresh with the next message. */
  clear(agentId: string): Promise<void>;
  resolve(approvalId: string, decision: string, text?: string): Promise<void>;
  voiceSettings(): Promise<VoiceSettings>;
  saveVoiceSettings(update: VoiceSettingsUpdate): Promise<VoiceSettings>;
  /** The `/voice` socket address for an agent, or null when this source cannot do voice. */
  voiceUrl(agentId: string): string | null;
};
