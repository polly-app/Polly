// How the page talks to the team backend. `TeamsApi` is what the views call; `HttpTeamsApi` is
// the real one (fetch plus the `/ws` event stream). The browser demo in `fake/` implements the
// same interface.
//
// Where the backend is: `?backend=http://127.0.0.1:1234&token=...` in the page address, else the
// development default (`make backend-dev`: port 8765, token "dev").

import type { FileRef } from "../agents/types";
import { uploadFile } from "../hub/upload";
import type { AgentLite, Post, Proposal, ProposalEdit, Snapshot, Team, TeamEvent, Timing } from "./types";

export type RoutineInput = { name: string; message: string; timing: Timing; who: string[]; enabled?: boolean };

export interface TeamsApi {
  readonly kind: "backend" | "fake";
  snapshot(): Promise<Snapshot>;
  agents(): Promise<AgentLite[]>;
  editProposal(id: string, edit: ProposalEdit): Promise<Proposal>;
  approve(id: string): Promise<Team>;
  reject(id: string): Promise<void>;
  /** You say something in a team's chat. Tagging nobody, it goes to the Lead. `files`: ids from `upload`. */
  post(teamId: string, text: string, files?: string[]): Promise<Post>;
  /** Keeps a file attached in a team's chat, for a post to name. */
  upload(teamId: string, file: File): Promise<FileRef>;
  /** A file attached in a team's chat; null when this api keeps none to fetch. */
  file(teamId: string, fileId: string): Promise<Blob>;
  rename(teamId: string, name: string): Promise<void>;
  setRoutine(teamId: string, routine: RoutineInput): Promise<void>;
  toggleRoutine(teamId: string, enabled: boolean): Promise<void>;
  removeRoutine(teamId: string): Promise<void>;
  runRoutine(teamId: string): Promise<void>;
  dismiss(teamId: string): Promise<void>;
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

const at = (id: string) => encodeURIComponent(id);

export class HttpTeamsApi implements TeamsApi {
  readonly kind = "backend" as const;
  constructor(private readonly address: BackendAddress = backendAddress()) {}

  private async call<T>(method: string, path: string, body?: unknown, timeoutMs = 30000): Promise<T> {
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
    if (!snap || !Array.isArray(snap.teams) || !Array.isArray(snap.posts)) throw new TeamsApiError("Not a team backend.");
    return snap;
  }

  snapshot = () => this.call<Snapshot>("GET", "/teams/snapshot");
  agents = () => this.call<AgentLite[]>("GET", "/agents");
  editProposal = (id: string, edit: ProposalEdit) => this.call<Proposal>("PATCH", `/teams/proposals/${at(id)}`, edit);
  // Making the agents takes a moment.
  approve = (id: string) => this.call<Team>("POST", `/teams/proposals/${at(id)}/approve`, undefined, 60000);
  reject = async (id: string) => void (await this.call("POST", `/teams/proposals/${at(id)}/reject`));
  post = (teamId: string, text: string, files?: string[]) => this.call<Post>("POST", `/teams/${at(teamId)}/posts`, { text, files: files ?? [] });
  upload = (teamId: string, file: File) => uploadFile(this.address, `/teams/${at(teamId)}/files`, file);
  file = async (teamId: string, fileId: string) => {
    const res = await fetch(`${this.address.url}/teams/${at(teamId)}/files/${at(fileId)}`, { headers: { Authorization: `Bearer ${this.address.token}` } });
    if (!res.ok) throw new TeamsApiError("The file is gone.");
    return res.blob();
  };
  rename = async (teamId: string, name: string) => void (await this.call("PATCH", `/teams/${at(teamId)}`, { name }));
  setRoutine = async (teamId: string, routine: RoutineInput) => void (await this.call("PUT", `/teams/${at(teamId)}/routine`, routine));
  toggleRoutine = async (teamId: string, enabled: boolean) => void (await this.call("PATCH", `/teams/${at(teamId)}/routine`, { enabled }));
  removeRoutine = async (teamId: string) => void (await this.call("DELETE", `/teams/${at(teamId)}/routine`));
  runRoutine = async (teamId: string) => void (await this.call("POST", `/teams/${at(teamId)}/routine/run`));
  dismiss = async (teamId: string) => void (await this.call("POST", `/teams/${at(teamId)}/dismiss`));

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
