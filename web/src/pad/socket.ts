// The pad's socket: the same office room as the office page, on the Worker's own origin. Redeems
// the pad code once (`pad-hello`), keeps the pad token for this tab in sessionStorage and resumes
// with it after a reconnect. Pings like the office page so the room keeps it.

import { PartySocket } from "partysocket";
import { useCallback, useEffect, useRef, useState } from "react";
import { PAD_CODE, parsePadServerMessage, PING, PING_INTERVAL_MS, type PadClientMessage, type PadServerMessage } from "../shared/net";

export type PadView = Extract<PadServerMessage, { t: "pad-view" }>;
export type Bye = Extract<PadServerMessage, { t: "pad-bye" }>["why"] | "bad-link";
export type PadLink = { office: string; secret: string };

/** The pad code from `?p=<officeCode>.<secret>`. */
export function readLink(search: string): PadLink | null {
  const p = new URLSearchParams(search).get("p") ?? "";
  const m = PAD_CODE.exec(p);
  return m ? { office: m[1], secret: m[2] } : null;
}

/** Where the Worker is: this page's origin, or `?server=` when testing against another one. */
function host(): string {
  const q = new URLSearchParams(location.search).get("server");
  return q && /^https?:\/\//.test(q) ? q.replace(/\/$/, "") : location.origin;
}

const tokenKey = (office: string) => `polly.pad.${office}`;

export function usePadSocket(link: PadLink | null) {
  const [connected, setConnected] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [view, setView] = useState<PadView | null>(null);
  const [bye, setBye] = useState<Bye | null>(link ? null : "bad-link");
  const socket = useRef<PartySocket | null>(null);

  useEffect(() => {
    if (!link) return;
    const s = new PartySocket({ host: host(), party: "office", room: link.office, maxRetries: Infinity, minReconnectionDelay: 500, maxReconnectionDelay: 8000 });
    socket.current = s;
    const hello = () => {
      const token = sessionStorage.getItem(tokenKey(link.office));
      const msg: PadClientMessage = token ? { t: "pad-resume", token } : { t: "pad-hello", secret: link.secret };
      s.send(JSON.stringify(msg));
    };
    s.addEventListener("open", hello);
    s.addEventListener("close", () => setConnected(false));
    s.addEventListener("message", (e: MessageEvent) => {
      const m = parsePadServerMessage(e.data);
      if (!m) return;
      if (m.t === "pad-ok") {
        sessionStorage.setItem(tokenKey(link.office), m.token);
        setName(m.name);
        setConnected(true);
      } else if (m.t === "pad-view") setView(m);
      else if (m.t === "pad-bye") {
        // A stale token after a long sleep: try the code once more before giving up.
        if (m.why === "expired" && sessionStorage.getItem(tokenKey(link.office))) {
          sessionStorage.removeItem(tokenKey(link.office));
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

  return { connected, name, view, bye, send };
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
