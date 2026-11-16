// Finding and talking to the backend from a web surface.
//
// In the app the page asks over the bridge (`backend.get`) and the app answers
// `backend.info { url, token }`. In a plain browser, `?backend=<url>&token=<token>` is used; in
// the Vite dev server with neither, `http://127.0.0.1:8765` with token `dev` (what
// `make backend-dev` runs) is tried. With no backend nothing here throws: callers see
// "disconnected" and carry on.

import { isNative, send, subscribe } from "../../shared/bridge";

export type BackendInfo = { url: string; token: string };

const DEV_BACKEND: BackendInfo = { url: "http://127.0.0.1:8765", token: "dev" };

function fromQuery(search: string): BackendInfo | null {
  try {
    const q = new URLSearchParams(search);
    const url = q.get("backend");
    if (!url) return null;
    return { url: url.replace(/\/+$/, ""), token: q.get("token") ?? "dev" };
  } catch {
    return null;
  }
}

/**
 * Calls `onInfo` with where the backend is, now or when the app says so (and again if the app
 * restarts it on another port). Returns the function that stops listening.
 */
export function discoverBackend(onInfo: (info: BackendInfo) => void): () => void {
  const query = typeof location === "undefined" ? null : fromQuery(location.search);
  if (query) {
    onInfo(query);
    return () => {};
  }
  if (isNative()) {
    const off = subscribe((msg) => {
      if (msg.type === "backend.info" && typeof msg.url === "string" && typeof msg.token === "string") {
        onInfo({ url: msg.url.replace(/\/+$/, ""), token: msg.token });
      }
    });
    send({ type: "backend.get" });
    return off;
  }
  if (import.meta.env.DEV) onInfo(DEV_BACKEND);
  return () => {};
}

export class BackendError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** One HTTP call to the backend. Resolves with the JSON body (null for an empty one). */
export async function api<T>(info: BackendInfo, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(info.url + path, {
    method,
    headers: { Authorization: `Bearer ${info.token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const detail = data && typeof data === "object" && "detail" in data ? String((data as { detail: unknown }).detail) : res.statusText;
    throw new BackendError(res.status, detail || `HTTP ${res.status}`);
  }
  return data as T;
}

export type Socket = { close(): void };

/**
 * A `/ws` connection that reconnects by itself: 1 s after the first drop, up to 10 s between
 * later tries. `onOpen` runs on every (re)connection, `onClose` on every drop.
 */
export function openSocket(info: BackendInfo, handlers: { onEvent(e: { type: string }): void; onOpen?(): void; onClose?(): void }): Socket {
  let ws: WebSocket | null = null;
  let closed = false;
  let delay = 1000;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ping: ReturnType<typeof setInterval> | null = null;

  const connect = () => {
    if (closed) return;
    try {
      ws = new WebSocket(`${info.url.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(info.token)}`);
    } catch {
      retry();
      return;
    }
    ws.onopen = () => {
      delay = 1000;
      handlers.onOpen?.();
      ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "ping" })), 25000);
    };
    ws.onmessage = (m) => {
      try {
        const e = JSON.parse(String(m.data));
        if (e && typeof e.type === "string") handlers.onEvent(e);
      } catch {
        // Not JSON: ignore.
      }
    };
    ws.onclose = () => {
      if (ping) clearInterval(ping);
      ping = null;
      if (closed) return;
      handlers.onClose?.();
      retry();
    };
    ws.onerror = () => ws?.close();
  };
  const retry = () => {
    if (closed) return;
    timer = setTimeout(connect, delay);
    delay = Math.min(delay * 2, 10000);
  };
  connect();
  return {
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      if (ping) clearInterval(ping);
      ws?.close();
    },
  };
}
