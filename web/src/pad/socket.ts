// The pad's socket: an office room (`?p=<officeCode>.<secret>`, the office page's QR in a shared
// office) or a solo office's relay (`?s=<relayId>.<secret>`, padRelay.ts on the Worker), both on
// the Worker's own origin and speaking the same pad protocol. Redeems the pad code once
// (`pad-hello`), keeps the pad token for this tab in sessionStorage and resumes with it after a
// reconnect. Pings like the office page so the room keeps it. Game events go to listeners, not
// state, so a roll's replay never waits on a render.

import { PartySocket } from "partysocket";
import { useCallback, useEffect, useRef, useState } from "react";
import { type GameEvent, PAD_CODE, type PadClientMessage, type PadServerMessage, type PadView, parsePadServerMessage, PING, PING_INTERVAL_MS } from "../shared/net";

export type { PadView };
export type Bye = Extract<PadServerMessage, { t: "pad-bye" }>["why"] | "bad-link";
export type PadLink = { party: "office" | "pad-relay"; room: string; secret: string };
export type PadEvent = { st: "darts" | "bowling" | "draw"; ev: GameEvent };

/** The pad code from `?p=` (an office) or `?s=` (a solo office's relay). */
export function readLink(search: string): PadLink | null {
  const q = new URLSearchParams(search);
  const p = q.get("p");
  const s = q.get("s");
  const m = PAD_CODE.exec(p ?? s ?? "");
  if (!m) return null;
  return { party: p ? "office" : "pad-relay", room: m[1], secret: m[2] };
}

/** Where the Worker is: this page's origin, or `?server=` when testing against another one. */
function host(): string {
  const q = new URLSearchParams(location.search).get("server");
  return q && /^https?:\/\//.test(q) ? q.replace(/\/$/, "") : location.origin;
}

const tokenKey = (l: PadLink) => `polly.pad.${l.party}.${l.room}`;
const read = (k: string) => {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) sessionStorage.removeItem(k);
    else sessionStorage.setItem(k, v);
  } catch {
    // Storage blocked: a reconnect then needs a new code.
  }
};

export type PadEvents = { on(cb: (e: PadEvent) => void): () => void };

export function usePadSocket(link: PadLink | null) {
  const [connected, setConnected] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [view, setView] = useState<PadView | null>(null);
  const [bye, setBye] = useState<Bye | null>(link ? null : "bad-link");
  /** The sender's clock minus ours (draw & guess deadlines). */
  const [skew, setSkew] = useState(0);
  const socket = useRef<PartySocket | null>(null);
  const listeners = useRef(new Set<(e: PadEvent) => void>());
  const events = useRef<PadEvents>({
    on: (cb) => {
      listeners.current.add(cb);
      return () => void listeners.current.delete(cb);
    },
  });

  useEffect(() => {
    if (!link) return;
    const s = new PartySocket({ host: host(), party: link.party, room: link.room, maxRetries: Infinity, minReconnectionDelay: 500, maxReconnectionDelay: 8000 });
    socket.current = s;
    const hello = () => {
      const token = read(tokenKey(link));
      const msg: PadClientMessage = token ? { t: "pad-resume", token } : { t: "pad-hello", secret: link.secret };
      s.send(JSON.stringify(msg));
    };
    s.addEventListener("open", hello);
    s.addEventListener("close", () => setConnected(false));
    s.addEventListener("message", (e: MessageEvent) => {
      if (e.data === "pong") return;
      const m = parsePadServerMessage(e.data);
      if (!m) return;
      if (m.t === "pad-ok") {
        write(tokenKey(link), m.token);
        setName(m.name);
        setConnected(true);
      } else if (m.t === "pad-view") {
        if (m.at !== undefined) setSkew(m.at - Date.now());
        setView(m);
      } else if (m.t === "pad-event") listeners.current.forEach((l) => l({ st: m.st, ev: m.ev }));
      // The drawing so far (draw & guess, a pad that came mid-round): handed on as one event.
      else if (m.t === "pad-strokes") listeners.current.forEach((l) => l({ st: "draw", ev: { k: "strokes-all", s: m.s } as unknown as GameEvent }));
      else if (m.t === "pad-bye") {
        // A stale token after a long sleep: try the code once more before giving up.
        if (m.why === "expired" && read(tokenKey(link))) {
          write(tokenKey(link), null);
          return;
        }
        setBye(m.why);
        s.close();
      }
    });
    const ping = setInterval(() => {
      if (s.readyState === WebSocket.OPEN) s.send(PING);
    }, PING_INTERVAL_MS);
    return () => {
      clearInterval(ping);
      s.close();
      socket.current = null;
    };
  }, [link]);

  const send = useCallback((msg: PadClientMessage) => {
    const s = socket.current;
    if (s && s.readyState === WebSocket.OPEN) s.send(JSON.stringify(msg));
  }, []);

  return { connected, name, view, bye, send, events: events.current, skew };
}

/** Keeps the screen awake while the page is visible (where the browser allows it). */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    type WakeLock = { release(): Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<WakeLock> } };
    let lock: WakeLock | null = null;
    const take = () => void nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    take();
    const vis = () => document.visibilityState === "visible" && take();
    document.addEventListener("visibilitychange", vis);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}

/** A short buzz where the phone can (Android); nothing elsewhere. */
export function buzz(ms: number | number[]) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Not allowed here.
  }
}
