// The backend's agent API for the agents tools (spec dev-mcp, design "Agents"): HTTP with the
// stack's Bearer token, and one `/ws?token=` socket (Node's global WebSocket) whose events are
// kept per agent in a ring buffer while polly-dev runs.

import type { BackendAddress, DevContext } from "../context.ts";
import { DevError, errorWords } from "../run.ts";
import { agentOf, type WsEvent } from "./turn.ts";

export type AgentRecord = {
  id: string;
  name: string;
  harness: string;
  role?: string;
  kind?: string;
  state: string;
  currentTask?: string;
  stateDetail?: string;
  title?: string;
};
export type ApprovalWire = {
  id: string;
  agentId: string;
  kind?: string;
  title: string;
  detail?: string;
  options?: { id: string; label: string; kind: string }[];
  card?: Record<string, unknown>;
  ts?: number;
};

/** One kept event: a polly-dev sequence number (for `since`), when it came, and the event. */
export type Kept = { seq: number; t: number; event: WsEvent };

export const RING_SIZE = 1000;
const HTTP_TIMEOUT_MS = 15_000;
const CONNECT_TIMEOUT_MS = 10_000;

export async function http<T>(b: BackendAddress, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${b.url}${path}`, {
    method,
    headers: { Authorization: `Bearer ${b.token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  }).catch((e) => {
    throw new DevError(`${method} ${path}: the backend did not answer (${errorWords(e)}).`);
  });
  const text = await res.text();
  if (!res.ok) {
    let detail = text;
    try {
      const j = JSON.parse(text) as { detail?: unknown };
      if (j.detail !== undefined) detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch {
      // Not JSON: the body as it is.
    }
    throw new DevError(`${method} ${path}: ${res.status} ${detail.slice(0, 500)}`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

export const api = {
  agents: (b: BackendAddress) => http<AgentRecord[]>(b, "GET", "/agents"),
  create: (b: BackendAddress, body: { name: string; harness: string }) => http<AgentRecord>(b, "POST", "/agents", body),
  send: (b: BackendAddress, id: string, text: string) => http<{ messageId: string }>(b, "POST", `/agents/${encodeURIComponent(id)}/messages`, { text }),
  cancel: (b: BackendAddress, id: string) => http<{ ok: boolean }>(b, "POST", `/agents/${encodeURIComponent(id)}/cancel`),
  harnesses: (b: BackendAddress) => http<{ id: string }[]>(b, "GET", "/harnesses"),
  officeHarness: (b: BackendAddress) => http<{ harness: string }>(b, "GET", "/settings/harness"),
  setOfficeHarness: (b: BackendAddress, harness: string) => http<{ harness: string }>(b, "PUT", "/settings/harness", { harness }),
  approvals: (b: BackendAddress) => http<ApprovalWire[]>(b, "GET", "/approvals"),
  decide: (b: BackendAddress, id: string, body: { decision: string; optionId?: string; text?: string }) =>
    http<{ ok: boolean }>(b, "POST", `/approvals/${encodeURIComponent(id)}`, body),
};

/** The `/ws` socket and what it has heard, per agent. Reconnects on the next ensure() after a close. */
export class EventStream {
  private ws: WebSocket | null = null;
  private url: string | null = null;
  private opening: Promise<void> | null = null;
  private seq = 0;
  private rings = new Map<string, Kept[]>();
  private states = new Map<string, string>();
  private listeners = new Set<(e: WsEvent) => void>();

  constructor(private ctx: DevContext) {}

  /** Connected to this backend, with its `hello` read (so no later event is missed). */
  ensure(b: BackendAddress): Promise<void> {
    if (this.url !== b.url) {
      // A new backend has new agents: what the old one said no longer applies.
      this.close();
      this.rings.clear();
      this.states.clear();
      this.url = b.url;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN && !this.opening) return Promise.resolve();
    return (this.opening ??= this.open(b).finally(() => (this.opening = null)));
  }

  private open(b: BackendAddress): Promise<void> {
    const wsUrl = `${b.url.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(b.token)}`;
    this.ctx.assertLocalUrl(wsUrl.replace(/^ws/, "http"));
    return new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      let hello = false;
      const timer = setTimeout(() => {
        ws.close();
        reject(new DevError("The backend's /ws did not say hello within 10 s."));
      }, CONNECT_TIMEOUT_MS);
      ws.onmessage = (m) => {
        let e: WsEvent;
        try {
          e = JSON.parse(String(m.data)) as WsEvent;
        } catch {
          return;
        }
        if (!hello && e.type === "hello") {
          hello = true;
          clearTimeout(timer);
          for (const a of (e.agents as AgentRecord[] | undefined) ?? []) this.states.set(a.id, a.state);
          this.ws = ws;
          resolve();
          return;
        }
        this.keep(e);
      };
      ws.onerror = () => {
        if (!hello) {
          clearTimeout(timer);
          reject(new DevError("Could not open the backend's /ws."));
        }
      };
      ws.onclose = (c) => {
        if (this.ws === ws) this.ws = null;
        if (!hello) {
          clearTimeout(timer);
          reject(new DevError(`The backend's /ws closed before hello (code ${c.code}).`));
        } else this.ctx.log.add("polly-dev", `agents: /ws closed (code ${c.code})`, "debug");
      };
    });
  }

  private keep(e: WsEvent): void {
    const id = agentOf(e);
    if (id) {
      if (e.type === "agent.updated" || e.type === "agent.created") this.states.set(id, String((e.agent as AgentRecord).state));
      const ring = this.rings.get(id) ?? [];
      ring.push({ seq: ++this.seq, t: Date.now(), event: e });
      if (ring.length > RING_SIZE) ring.splice(0, ring.length - RING_SIZE);
      this.rings.set(id, ring);
    }
    for (const fn of this.listeners) {
      try {
        fn(e);
      } catch (err) {
        this.ctx.log.add("polly-dev", `agents: a listener failed: ${errorWords(err)}`, "warn");
      }
    }
  }

  /** Calls `fn` with every event from now on; returns the unsubscribe. */
  listen(fn: (e: WsEvent) => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  /** Kept events of one agent with `seq` above `since`, oldest first. */
  events(agentId: string, since = 0): Kept[] {
    return (this.rings.get(agentId) ?? []).filter((k) => k.seq > since);
  }

  /** The agent's state as last heard, or null. */
  state(agentId: string): string | null {
    return this.states.get(agentId) ?? null;
  }

  get lastSeq(): number {
    return this.seq;
  }

  close(): void {
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
  }
}
