// The ask box's state (Private Intelligence): open or closed, the conversation, and whether Polly is
// working. The app opens it (`companion.local.ask.open`, after a rest on the notch or a Control + Fn
// hold); a request goes to the backend's `/companion/local/request` with the backend's token; the
// panel takes the keyboard only while the box is open (`companion.local.ask.keys`).

import type { BridgeMessage } from "../../shared/bridge";

export type Turn = { id: number; text: string; say: string; done: string[]; error?: string; pending: boolean };
export type AskState = { open: boolean; leaving: boolean; turns: Turn[]; busy: boolean; via: string; notch: { w: number; h: number } };
export type Backend = { url: string; token: string };

type Fetch = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const ERRORS: Record<string, string> = {
  "mode-off": "Private Intelligence is off. Turn it on in Settings.",
  "model-failed": "The local model did not answer. Try again.",
  "companion-off": "The companion is off.",
  off: "Private Intelligence is off.",
  empty: "Type what you want Polly to do.",
};

export function createAskStore(deps: { send(m: BridgeMessage): void; fetch?: Fetch }) {
  let state: AskState = { open: false, leaving: false, turns: [], busy: false, via: "", notch: { w: 185, h: 32 } };
  let leave: ReturnType<typeof setTimeout> | undefined;
  let backend: Backend | null = null;
  let seq = 0;
  const listeners = new Set<() => void>();
  const set = (next: Partial<AskState>) => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };
  const doFetch: Fetch = deps.fetch ?? ((url, init) => fetch(url, init));

  const open = (via: string) => {
    if (state.open && !state.leaving) return;
    clearTimeout(leave);
    set({ open: true, leaving: false, via });
    deps.send({ type: "companion.local.ask.keys", on: true });
  };
  const close = () => {
    if (!state.open || state.leaving) return;
    // The box goes back into the notch, then is gone.
    set({ leaving: true });
    deps.send({ type: "companion.local.ask.keys", on: false });
    clearTimeout(leave);
    leave = setTimeout(() => set({ open: false, leaving: false }), 460);
  };

  async function ask(text: string) {
    const clean = text.trim();
    if (!clean || state.busy) return;
    const id = ++seq;
    set({ busy: true, turns: [...state.turns, { id, text: clean, say: "", done: [], pending: true }].slice(-6) });
    const finish = (patch: Partial<Turn>) =>
      set({ busy: false, turns: state.turns.map((t) => (t.id === id ? { ...t, ...patch, pending: false } : t)) });
    if (!backend) {
      deps.send({ type: "office.backendRequest" });
      finish({ error: "Polly's backend is not ready yet. Try again in a moment." });
      return;
    }
    try {
      const r = await doFetch(`${backend.url}/companion/local/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${backend.token}` },
        body: JSON.stringify({ text: clean }),
      });
      const body = (await r.json().catch(() => ({}))) as { say?: string; done?: string[]; error?: string; detail?: string };
      if (!r.ok) finish({ error: ERRORS[body.detail ?? ""] ?? "Polly could not answer that." });
      else if (body.error) finish({ error: ERRORS[body.error] ?? "Polly could not answer that." });
      else finish({ say: String(body.say ?? ""), done: Array.isArray(body.done) ? body.done.map(String) : [] });
    } catch {
      finish({ error: "Polly's backend is not answering." });
    }
  }

  async function reset() {
    set({ turns: [] });
    if (!backend) return;
    await doFetch(`${backend.url}/companion/local/request/reset`, { method: "POST", headers: { Authorization: `Bearer ${backend.token}` } }).catch(() => undefined);
  }

  function handle(msg: BridgeMessage) {
    if (msg.type === "companion.local.ask.open") open(String(msg.via ?? ""));
    else if (msg.type === "office.backend" && typeof msg.url === "string" && typeof msg.token === "string") backend = { url: msg.url.replace(/\/$/, ""), token: msg.token };
    else if (msg.type === "companion.stopAll") close();
    else if (msg.type === "companion.display") {
      const n = msg.notch as { w?: number; h?: number } | undefined;
      if (n && Number(n.w) > 0 && Number(n.h) > 0) set({ notch: { w: Number(n.w), h: Number(n.h) } });
    }
  }

  return {
    get: () => state,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    handle,
    open,
    close,
    ask,
    reset,
    start() {
      deps.send({ type: "office.backendRequest" });
    },
  };
}
export type AskStore = ReturnType<typeof createAskStore>;
