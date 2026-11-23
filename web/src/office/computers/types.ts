// An agent's computer as the backend describes it (`sandboxes/service.py`, `view`). The page
// never sees a sandbox id, a Daytona key or a stream token.

export type ComputerState = "none" | "starting" | "running" | "stopped" | "error";
export type Control = "agent" | "user";

export type ComputerAction = {
  id: string;
  ts: number;
  by: "agent" | "user";
  tool: string;
  text: string;
  status: "running" | "done" | "failed" | "waiting";
  /** Where on the screen it happened (screen pixels), for the agent's cursor. */
  x?: number | null;
  y?: number | null;
};

/** The page open in the computer's browser, for the address bar. */
export type ComputerPage = { url: string; title: string; canGoBack: boolean };

/** How the user ends a turn at the computer. */
export type HandbackOutcome = "done" | "couldnt" | "handed_back";

export type Computer = {
  agentId: string;
  state: ComputerState;
  control: Control;
  lastError: string;
  lastActions: ComputerAction[];
  /** False: there is no Daytona key, so a computer cannot be started. */
  available: boolean;
  /** True on the in-memory stand-in (`POLLY_SANDBOX_FAKE=1`). */
  pretend: boolean;
  network: "default" | "allow_list";
  allowDomains: string[];
  autoStopMinutes: number;
  /** Seconds without input before control returns to the agent. */
  idleSeconds: number;
  controlSince: number | null;
  /** What the agent asked the user to do on its computer, while that is open. */
  loginAsk: { id: string; site: string; why: string; task?: string } | null;
  /** The browser's page, while the computer runs and the browser is open. */
  page?: ComputerPage | null;
};

export type DaytonaKeyStatus = { hasKey: boolean; source: "env" | "file" | "fake" | null };

/** The `/ws` events this feature reads. */
export type ComputerEvent =
  | { type: "computer.state"; agentId: string; computer: Computer }
  | { type: "computer.action"; agentId: string; action: ComputerAction }
  | { type: "agent.removed"; agentId?: string; id?: string }
  | { type: "approval.resolved"; id?: string; approvalId?: string; agentId?: string; decision?: string };

/** What the live view sends while the user drives, in screen pixels. */
export type InputMessage =
  | { kind: "move" | "down" | "up"; x: number; y: number; button?: "left" | "right" | "middle" }
  | { kind: "scroll"; x: number; y: number; steps: number }
  | { kind: "key"; key: string; modifiers: string[] }
  | { kind: "text"; text: string };
