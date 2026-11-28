// The shared agent contract, as Stage 2 reads it (see the stage2-command-center spec). Stage 1
// owns the real types under `office/agents/`; when it merges, re-export them from here.

import type { Card, FileRef } from "../agents/types";
import type { ScreenChoices, SpaceMeta } from "../spaces/types";

export type AgentRole = "chief" | "lead" | "member";
export type AgentState = "idle" | "working" | "needs_you" | "stuck" | "offline";

export type BannerColor = "purple" | "lilac" | "blue" | "lime" | "yellow" | "pink" | "orange" | "teal";
export type BannerPattern = "dither" | "grid" | "waves" | "rings" | "stripes";
/** The agent's colour and the animated pattern on its banner, chat header and face tile. */
export type Banner = { color: BannerColor; pattern: BannerPattern };
export type Helper = { who: string; when: string };
/** What the agent is and how it works, in the parts the user edits one by one. */
export type AgentProfile = { summary: string; howItWorks: string[]; always: string[]; never: string[]; helpers: Helper[]; askUser: string };
export type Access = "off" | "ask";
/** Its own cloud computer, and the user's browser and desktop (only ever after asking). */
export type ComputerAccess = { cloud: boolean; browser: Access; desktop: Access };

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
  /** When the last message in its chat was written (epoch seconds); 0 or missing for none. */
  lastChatAt?: number;
  /** What it is ("QA Engineer"). Older backends leave the rest of these out. */
  title?: string;
  profile?: AgentProfile;
  /** First-message ideas for its chat's greeting. */
  starters?: string[];
  access?: ComputerAccess;
  banner?: Banner;
  /** The marketplace template it came from ("" for none), that version, and the parts changed since. */
  templateId?: string;
  templateVersion?: number;
  edited?: string[];
};

/** What can change on an agent from the tablet. */
export type AgentPatch = Partial<Pick<Agent, "name" | "appearance" | "instructions" | "title" | "profile" | "starters" | "access" | "banner" | "templateVersion" | "edited">>;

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
  /** The agent asked the user to do something on its computer (a sign-in, a code). */
  computerLogin?: boolean;
  /** The agent asked for a key for the Vault: its name, why, and where it may go. */
  vaultRequest?: { name: string; why: string; hosts: string[] };
  /** A choice or form card the agent asked with `polly-ui`; answered with its own controls. */
  card?: Card;
};

export type ChatMessage = { id: string; agentId: string; role: "user" | "agent"; text: string; done: boolean; files?: FileRef[] };

/** The `/ws` events this stage reads. Chunks of one streamed message share a `messageId`. */
export type HubEvent =
  | { type: "agent.created" | "agent.updated"; agent: Agent }
  | { type: "agent.removed"; agentId: string }
  /** The conversation was cleared: the agent starts afresh. */
  | { type: "agent.cleared"; agentId: string }
  | { type: "agent.message"; agentId: string; messageId: string; role: "user" | "agent"; text: string; done: boolean; files?: FileRef[] }
  | { type: "agent.activity"; agentId: string; text: string }
  | { type: "approval.requested"; approval: Approval }
  /** `by: "voice"` and the option's `label` when the voice answered it (voice mode). */
  | { type: "approval.resolved"; approvalId: string; decision: string; agentId?: string; by?: string; label?: string }
  /** An agent's memory (`scope` is its id) or the office memory (`office`) changed. */
  | { type: "memory.updated"; scope: string }
  /** The office's skills changed (made, changed, given, removed). */
  | { type: "skills.updated" }
  /** A space was made or changed (office/spaces). */
  | { type: "space.updated"; space: SpaceMeta }
  /** What the user saved in a space changed. */
  | { type: "space.state"; id: string }
  | { type: "space.removed"; id: string }
  /** What the space screens were set to show. */
  | { type: "space.screens"; screens: ScreenChoices }
  // The host's agent in a meeting (spec meeting-agent): relayed to the office room by agentBridge.ts.
  | { type: "meeting.agent.state"; meetingId: string; words: string; busy: boolean }
  | { type: "meeting.agent.answer"; meetingId: string; askId: string; text: string }
  | { type: "meeting.board.put"; meetingId: string; screen: number; boardId: string; title: string; kind: string | null; html: string; picture: { title: string; summary: string; highlights: { label: string; value: string }[] } }
  | { type: "meeting.board.clear"; meetingId: string; screen: number };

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
  /** `files`: ids of files uploaded with `upload`. */
  send(agentId: string, text: string, files?: string[]): Promise<void>;
  /** Keeps a file attached in an agent's chat, for a message to name. */
  upload?(agentId: string, file: File): Promise<FileRef>;
  cancel(agentId: string): Promise<void>;
  /** Empties the conversation; the agent forgets it and starts afresh with the next message. */
  clear(agentId: string): Promise<void>;
  resolve(approvalId: string, decision: string, text?: string): Promise<void>;
  voiceSettings(): Promise<VoiceSettings>;
  saveVoiceSettings(update: VoiceSettingsUpdate): Promise<VoiceSettings>;
  /** The `/voice` socket address for an agent, or null when this source cannot do voice. */
  voiceUrl(agentId: string): string | null;
  /**
   * Any other backend route (marketplace, memory, agent changes, grants). The built-in fake
   * answers the ones the demo needs from memory. Errors carry the backend's own sentence.
   */
  request<T>(method: string, path: string, body?: unknown): Promise<T>;
  /** A file the backend serves behind the token (an image an agent showed). The fake has none. */
  file?(path: string): Promise<Blob>;
};
