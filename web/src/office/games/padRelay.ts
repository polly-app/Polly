// The page's side of the solo pad relay (spec game-room-play; server/src/padRelay.ts): in an office
// with no shared room, the page hosts the games (localHost.ts) and this socket carries them to the
// phone. Opened the first time "Use your phone" is pressed (or a game is joined after a phone was
// used here before), kept for the session, closed when the office goes shared (the office room
// pairs pads itself then).
//
// The relay id and its key live in localStorage, so the same Mac keeps its relay and a phone
// paired earlier can come back. A relay held by another key (`r-bye taken`) is swapped for a new one.

import { PartySocket } from "partysocket";
import {
  type GameClientMessage,
  type GameEvent,
  makeCode,
  type PadView,
  parseRelayServerMessage,
  PING,
  PING_INTERVAL_MS,
  type RelayHostMessage,
} from "../../shared/net";
import { serverUrl } from "../multiplayer/config";

export type RelayHooks = {
  name(): string;
  onCode(code: string, exp: number): void;
  onPads(n: number): void;
  onInput(m: Extract<GameClientMessage, { t: "g-act" | "g-aim" }>): void;
  /** The pad's view now (sent again whenever the relay comes back). */
  view(): PadView | null;
};

type Saved = { id: string; key: string; used?: boolean };
const KEY = "polly.padrelay";

const hex = (n: number): string => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
};

function load(): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    return v && typeof v.id === "string" && typeof v.key === "string" ? v : null;
  } catch {
    return null;
  }
}
function save(v: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    // Storage blocked: a new relay each session, which only means pairing again.
  }
}
const fresh = (): Saved => ({ id: makeCode(), key: hex(16) });

/** A phone was paired from this Mac before (so joining a game reopens the relay for it). */
export const relayUsedBefore = (): boolean => load()?.used === true;

export class PadRelayLink {
  private socket: PartySocket | null = null;
  private pinger: ReturnType<typeof setInterval> | null = null;
  private ready = false;
  private wantCode = false;
  private saved: Saved = load() ?? fresh();

  constructor(private readonly hooks: RelayHooks) {}

  get open(): boolean {
    return this.socket !== null;
  }

  /** Connects (once). */
  start(): void {
    if (this.socket) return;
    save(this.saved);
    const s = new PartySocket({ host: serverUrl(), party: "pad-relay", room: this.saved.id, maxRetries: Infinity, minReconnectionDelay: 500, maxReconnectionDelay: 8000 });
    this.socket = s;
    s.addEventListener("open", () => this.send({ t: "r-hello", key: this.saved.key, name: this.hooks.name() }));
    s.addEventListener("close", () => {
      this.ready = false;
    });
    s.addEventListener("message", (e: MessageEvent) => {
      if (e.data === "pong") return;
      const m = parseRelayServerMessage(e.data);
      if (!m) return;
      switch (m.t) {
        case "r-ok": {
          this.ready = true;
          if (this.wantCode) {
            this.wantCode = false;
            this.send({ t: "g-pad-code" });
          }
          const v = this.hooks.view();
          if (v) this.send({ t: "r-view", v });
          return;
        }
        case "r-bye":
          // Another key holds this id: start over with a new relay.
          this.stop();
          this.saved = fresh();
          this.start();
          return;
        case "g-pad-code":
          return this.hooks.onCode(m.code, m.exp);
        case "r-pads":
          if (m.n > 0 && !this.saved.used) save((this.saved = { ...this.saved, used: true }));
          return this.hooks.onPads(m.n);
        case "r-input":
          return this.hooks.onInput(m.m);
      }
    });
    this.pinger = setInterval(() => {
      if (s.readyState === WebSocket.OPEN) s.send(PING);
    }, PING_INTERVAL_MS);
  }

  /** Asks the relay for a pad code (connecting first if need be). */
  requestCode(): void {
    this.start();
    if (this.ready) this.send({ t: "g-pad-code" });
    else this.wantCode = true;
  }

  sendView(v: PadView): void {
    if (this.ready) this.send({ t: "r-view", v });
  }

  sendEvent(st: "darts" | "bowling" | "draw", ev: GameEvent): void {
    if (this.ready) this.send({ t: "r-event", st, ev });
  }

  /** Disconnects (the office went shared, or tests). */
  stop(): void {
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
    this.ready = false;
    this.wantCode = false;
    this.socket?.close();
    this.socket = null;
    this.hooks.onPads(0);
  }

  private send(m: RelayHostMessage): void {
    const s = this.socket;
    if (s && s.readyState === WebSocket.OPEN) s.send(JSON.stringify(m));
  }
}
