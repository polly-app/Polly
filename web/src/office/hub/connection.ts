// Finding and talking to the backend. In the app the native side answers `office.backendRequest`
// with `office.backend { url, token }`. In a browser, `?backend=http://127.0.0.1:8765&token=dev`
// does the same, and a dev build also tries the `make backend-dev` address on its own.

import { isNative, send, subscribe } from "../../shared/bridge";
import type { Agent, HubSource, VoiceSettings } from "./contract";
import { readApproval, readEvent, readMessage, type Wire } from "./engineShapes";
import { uploadFile } from "./upload";

export type BackendConfig = { url: string; token: string };

const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

/** A loopback backend address from the page's query string, or null. Anything else is refused. */
export function configFromSearch(search: string): BackendConfig | null {
  const q = new URLSearchParams(search);
  const url = (q.get("backend") ?? "").replace(/\/+$/, "");
  const token = q.get("token") ?? "";
  return LOOPBACK.test(url) && token ? { url, token } : null;
}

const parseConfig = (msg: Record<string, unknown>): BackendConfig | null => {
  const url = typeof msg.url === "string" ? msg.url.replace(/\/+$/, "") : "";
  const token = typeof msg.token === "string" ? msg.token : "";
  return LOOPBACK.test(url) && token ? { url, token } : null;
};

/** Calls `listener` whenever the app sends the backend address (`office.backend`). */
export function onBackendConfig(listener: (config: BackendConfig) => void): () => void {
  return subscribe((msg) => {
    const config = msg.type === "office.backend" ? parseConfig(msg) : null;
    if (config) listener(config);
  });
}

/** Asks the app for the backend address. Resolves null in a browser or when the app stays silent. */
export function configFromApp(timeoutMs = 1500): Promise<BackendConfig | null> {
  if (!isNative()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const done = (value: BackendConfig | null) => {
      off();
      clearTimeout(timer);
      resolve(value);
    };
    const off = onBackendConfig(done);
    const timer = setTimeout(() => done(null), timeoutMs);
    send({ type: "office.backendRequest" });
  });
}

/** True when the address answers the agent routes with this token. */
export async function reachable(config: BackendConfig): Promise<boolean> {
  try {
    const r = await fetch(`${config.url}/agents`, { headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(4000) });
    return r.ok && Array.isArray(await r.json());
  } catch {
    return false;
  }
}

export function createBackendSource(config: BackendConfig): HubSource {
  let socket: WebSocket | null = null;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | null = null;

  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const r = await fetch(config.url + path, {
      method,
      headers: { Authorization: `Bearer ${config.token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) {
      // The backend's own sentence when it gave one.
      let detail = "";
      try {
        const body = (await r.json()) as { detail?: unknown };
        if (typeof body?.detail === "string") detail = body.detail;
      } catch {
        // No body.
      }
      throw new Error(detail || `${method} ${path}: ${r.status}`);
    }
    if (r.status === 204) return null as T;
    return (await r.json()) as T;
  };
  const snapshot = async () => ({ agents: await call<Agent[]>("GET", "/agents"), approvals: (await call<Wire[]>("GET", "/approvals")).map(readApproval) });

  return {
    kind: "backend",
    async start(handlers) {
      handlers.snapshot(await snapshot());
      const connect = (first: boolean) => {
        if (stopped) return;
        const ws = new WebSocket(`${config.url.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(config.token)}`);
        socket = ws;
        ws.onopen = () => {
          handlers.online(true);
          // Anything that changed while the socket was down.
          if (!first) snapshot().then(handlers.snapshot, () => undefined);
        };
        ws.onmessage = (m) => {
          try {
            const raw = JSON.parse(String(m.data)) as Wire | null;
            const e = raw && typeof raw.type === "string" ? readEvent(raw) : null;
            if (e) handlers.event(e);
          } catch {
            // Not ours.
          }
        };
        ws.onclose = () => {
          if (stopped) return;
          handlers.online(false);
          retry = setTimeout(() => connect(false), 1500);
        };
      };
      connect(true);
    },
    stop() {
      stopped = true;
      if (retry) clearTimeout(retry);
      socket?.close();
    },
    history: async (id) => (await call<Wire[]>("GET", `/agents/${encodeURIComponent(id)}/messages`)).map((m) => readMessage(id, m)),
    send: async (id, text, files) => void (await call("POST", `/agents/${encodeURIComponent(id)}/messages`, { text, files: files ?? [] })),
    upload: (id, file) => uploadFile(config, `/agents/${encodeURIComponent(id)}/files`, file),
    cancel: async (id) => void (await call("POST", `/agents/${encodeURIComponent(id)}/cancel`)),
    clear: async (id) => void (await call("DELETE", `/agents/${encodeURIComponent(id)}/messages`)),
    resolve: async (id, decision, text) => void (await call("POST", `/approvals/${encodeURIComponent(id)}`, { decision, text })),
    voiceSettings: () => call<VoiceSettings>("GET", "/settings/voice"),
    saveVoiceSettings: (update) => call<VoiceSettings>("PUT", "/settings/voice", update),
    request: (method, path, body) => call(method, path, body),
    file: async (path) => {
      const r = await fetch(config.url + path, { headers: { Authorization: `Bearer ${config.token}` } });
      if (!r.ok) throw new Error(`GET ${path}: ${r.status}`);
      return r.blob();
    },
    voiceUrl: (id) => `${config.url.replace(/^http/, "ws")}/voice?token=${encodeURIComponent(config.token)}&agentId=${encodeURIComponent(id)}`,
  };
}
