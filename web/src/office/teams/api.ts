// How the page talks to the team backend. `TeamsApi` is what the views call; `HttpTeamsApi` is
// the real one (fetch plus the `/ws` event stream). The browser fake in `fake/` implements the
// same interface.
//
// Where the backend is: `?backend=http://127.0.0.1:1234&token=...` in the page address, else the
// development default (`make backend-dev`: port 8765, token "dev").
// Merge point: when the app hands the page its backend address over the bridge, read it here.

import type { AgentLite, Proposal, ProposalEdit, Snapshot, Team, TeamEvent } from "./types";

export interface TeamsApi {
  readonly kind: "backend" | "fake";
  snapshot(): Promise<Snapshot>;
  agents(): Promise<AgentLite[]>;
  /** Drafts a team for a goal. */
  propose(goal: string): Promise<Proposal>;
  editProposal(id: string, edit: ProposalEdit): Promise<Proposal>;
  approve(id: string): Promise<Team>;
  reject(id: string): Promise<void>;
  keep(teamId: string): Promise<void>;
  dismiss(teamId: string): Promise<void>;
  /** A follow-up goal for a team that has delivered. */
  addGoal(teamId: string, goal: string): Promise<void>;
  /** The user's answer to a sign-off: "approve" or "reject". */
  decide(signoffId: string, decision: string): Promise<void>;
  /** A message straight to one agent (the Lead of its team is told). */
  messageAgent(agentId: string, text: string): Promise<void>;
  /** Every event until the returned function is called. `onOpen` runs on each (re)connection. */
  subscribe(onEvent: (event: TeamEvent) => void, onOpen?: () => void): () => void;
}

export type BackendAddress = { url: string; token: string };

export function backendAddress(search: string = typeof location === "undefined" ? "" : location.search): BackendAddress {
  const q = new URLSearchParams(search);
  return { url: (q.get("backend") ?? "http://127.0.0.1:8765").replace(/\/+$/, ""), token: q.get("token") ?? "dev" };
}

/** An error whose message is the backend's own sentence, ready to show. */
export class TeamsApiError extends Error {}

export class HttpTeamsApi implements TeamsApi {
  readonly kind = "backend" as const;
  constructor(private readonly address: BackendAddress = backendAddress()) {}

  private async call<T>(method: string, path: string, body?: unknown, timeoutMs = 15000): Promise<T> {
    const res = await fetch(this.address.url + path, {
      method,
      headers: { Authorization: `Bearer ${this.address.token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const detail = (data as { detail?: unknown } | null)?.detail;
      throw new TeamsApiError(typeof detail === "string" ? detail : `The backend answered ${res.status}.`);
    }
    return data as T;
  }

  /** Throws unless a team backend answers at the address. */
  async probe(): Promise<Snapshot> {
    const snap = await this.call<Snapshot>("GET", "/teams/snapshot", undefined, 1500);
    if (!snap || !Array.isArray(snap.teams) || !Array.isArray(snap.proposals)) throw new TeamsApiError("Not a team backend.");
    return snap;
  }

  snapshot = () => this.call<Snapshot>("GET", "/teams/snapshot");
  agents = () => this.call<AgentLite[]>("GET", "/agents");
  propose = (goal: string) => this.call<Proposal>("POST", "/teams/proposals", { goal });
  editProposal = (id: string, edit: ProposalEdit) => this.call<Proposal>("PATCH", `/teams/proposals/${encodeURIComponent(id)}`, edit);
  approve = (id: string) => this.call<Team>("POST", `/teams/proposals/${encodeURIComponent(id)}/approve`);
  reject = async (id: string) => void (await this.call("POST", `/teams/proposals/${encodeURIComponent(id)}/reject`));
  keep = async (teamId: string) => void (await this.call("POST", `/teams/${encodeURIComponent(teamId)}/keep`));
  dismiss = async (teamId: string) => void (await this.call("POST", `/teams/${encodeURIComponent(teamId)}/dismiss`));
  addGoal = async (teamId: string, goal: string) => void (await this.call("POST", `/teams/${encodeURIComponent(teamId)}/goals`, { goal }));
  decide = async (signoffId: string, decision: string) => void (await this.call("POST", `/approvals/${encodeURIComponent(signoffId)}`, { decision }));
  messageAgent = async (agentId: string, text: string) => void (await this.call("POST", `/agents/${encodeURIComponent(agentId)}/messages`, { text }));

  subscribe(onEvent: (event: TeamEvent) => void, onOpen?: () => void): () => void {
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    let wait = 500;
    const open = () => {
      if (closed) return;
      socket = new WebSocket(`${this.address.url.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(this.address.token)}`);
      socket.onopen = () => {
        wait = 500;
        onOpen?.();
      };
      socket.onmessage = (m) => {
        try {
          const event = JSON.parse(String(m.data)) as TeamEvent;
          if (event && typeof event.type === "string") onEvent(event);
        } catch {
          // Not JSON: not ours.
        }
      };
      socket.onclose = () => {
        if (closed) return;
        timer = setTimeout(open, wait);
        wait = Math.min(wait * 2, 8000);
      };
    };
    open();
    return () => {
      closed = true;
      if (timer !== null) clearTimeout(timer);
      socket?.close();
    };
  }
}
