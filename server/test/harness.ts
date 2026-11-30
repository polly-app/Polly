// The test side of the local server: one per test file, on a free port, in memory. It offers what
// the suites were written against (`SELF.fetch` with WebSocket upgrades, room stubs, running code
// inside a room, firing its alarm) on top of `src/local`, and speaks to sockets the way a page
// does on AWS: a frame over 32 KB goes up through `POST /api/frames`, a `frame-ref` coming back
// is fetched, and a `closing` message gives the close its code.

import { FRAME_MAX } from "../src/ports";
import { startLocalServer } from "../src/local/server";
import { inRoom } from "../src/runtime/runtime";
import type { Room, RoomStorage } from "../src/runtime/room";
import type { RoomKind } from "../src/ports";
import { WebSocket as NodeSocket } from "ws";

export const ORIGIN = "https://polly.test";

// Fake LiveKit keys for the token tests (voice-and-boardroom); nothing calls LiveKit.
const LIVEKIT = { url: "wss://polly-test.livekit.invalid", key: "APItestkey", secret: "test-secret-that-is-long-enough-for-hs256" };

const server = await startLocalServer({ port: 0, publicOrigin: ORIGIN, quiet: !process.env.POLLY_LOG, liveKit: LIVEKIT });

export const ports = server.ports;
/** The local server's own address (http://127.0.0.1:<port>). */
export const BASE = server.url;
const local = (url: string) => (url.startsWith(ORIGIN) ? server.url + url.slice(ORIGIN.length) : url);

type Event = { data?: string; code?: number; reason?: string };
/** Any listener a suite passes (a `MessageEvent` or `CloseEvent` handler): it gets the fields it reads. */
type Listener = (e: never) => void;

/** A page's socket, with the `WebSocket` members the suites use. */
export class TestSocket {
  private listeners = new Map<string, Listener[]>();
  private early = new Map<string, Event[]>();
  private chain: Promise<unknown> = Promise.resolve();
  private closingCode: number | null = null;
  private closingReason = "";
  private resume: string | null = null;
  constructor(
    private readonly ws: NodeSocket,
    private readonly code: string | null,
  ) {
    ws.on("message", (raw) => {
      const data = raw.toString();
      this.chain = this.chain.then(async () => {
        if (data === "pong") return this.emit("message", { data });
        let msg = null as { t?: string; url?: string; code?: number; reason?: string; resume?: string } | null;
        try {
          msg = JSON.parse(data) as typeof msg;
        } catch {
          // Not JSON: passed on as it is.
        }
        if (msg?.t === "closing") {
          this.closingCode = msg.code ?? 1000;
          this.closingReason = msg.reason ?? "";
          return;
        }
        if (msg?.t === "frame-ref" && msg.url) {
          const body = await (await fetch(msg.url)).text();
          return this.emit("message", { data: body });
        }
        if (msg?.t === "welcome" && typeof msg.resume === "string") this.resume = msg.resume;
        this.emit("message", { data });
      });
    });
    ws.on("error", () => {});
    ws.on("close", (code, reason) => {
      this.chain = this.chain.then(() => this.emit("close", { code: this.closingCode ?? code, reason: this.closingCode !== null ? this.closingReason : reason.toString() }));
    });
  }

  private emit(type: string, e: Event) {
    const ls = this.listeners.get(type);
    if (ls?.length) ls.forEach((l) => l(e as never));
    else this.early.set(type, [...(this.early.get(type) ?? []), e]);
  }

  accept() {}

  get readyState() {
    return this.ws.readyState;
  }

  addEventListener(type: string, l: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), l]);
    const waiting = this.early.get(type);
    if (waiting) {
      this.early.delete(type);
      waiting.forEach((e) => l(e as never));
    }
  }

  send(data: string) {
    this.chain = this.chain.then(async () => {
      if (data.length <= FRAME_MAX) return this.ws.send(data);
      // Too big for a frame: upload it, then send the reference (as the page does).
      const res = await fetch(`${server.url}/api/frames`, { method: "POST", body: JSON.stringify({ code: this.code, resume: this.resume, size: Buffer.byteLength(data) }) });
      if (!res.ok) return;
      const { key, url } = (await res.json()) as { key: string; url: string };
      await fetch(url, { method: "PUT", body: data });
      this.ws.send(JSON.stringify({ t: "frame-ref", key }));
    });
  }

  close(code?: number, reason?: string) {
    this.ws.close(code ?? 1000, reason);
  }

  /** Sends as it is, however big (a page that ignores the frame limit). */
  raw(data: string) {
    this.ws.send(data);
  }
}

type FetchResult = Response & { webSocket?: TestSocket | null };

async function upgrade(url: string, headers: Record<string, string>): Promise<FetchResult> {
  const target = local(url).replace(/^http/, "ws");
  const ws = new NodeSocket(target, { headers: headers.Origin ? { Origin: headers.Origin } : {} });
  return new Promise((resolve) => {
    ws.once("open", () => {
      const m = /\/parties\/[^/]+\/([^/?]+)/.exec(url);
      const res = new Response(null, { status: 200 }) as FetchResult;
      res.webSocket = new TestSocket(ws, m ? decodeURIComponent(m[1]) : null);
      resolve(res);
    });
    ws.once("unexpected-response", (_req, msg) => {
      const res = new Response(null, { status: msg.statusCode ?? 500 }) as FetchResult;
      res.webSocket = null;
      resolve(res);
    });
    ws.once("error", () => {
      const res = new Response(null, { status: 500 }) as FetchResult;
      res.webSocket = null;
      resolve(res);
    });
  });
}

export const SELF = {
  async fetch(input: string, init: RequestInit = {}): Promise<FetchResult> {
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const h: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) h[k.toLowerCase() === "origin" ? "Origin" : k] = v;
    if (h.upgrade?.toLowerCase() === "websocket") return upgrade(input, h);
    return fetch(local(input), init) as Promise<FetchResult>;
  },
};

/** A room by name, as the suites address one. */
export type Stub = { kind: RoomKind; name: string };
const stubs = (kind: RoomKind) => ({ idFromName: (name: string) => name, get: (name: string): Stub => ({ kind, name }) });
export const env = { Office: stubs("office"), PadRelay: stubs("relay"), LIVEKIT_URL: LIVEKIT.url, LIVEKIT_API_KEY: LIVEKIT.key, LIVEKIT_API_SECRET: LIVEKIT.secret };

/** Runs `fn` inside one run of the room; what it changes is committed with the run. */
export function runInDurableObject<T, R = Room>(stub: Stub, fn: (room: R, state: { storage: RoomStorage }) => T | Promise<T>): Promise<T> {
  return inRoom(ports, stub.kind, stub.name, async (room: Room) => fn(room as never, { storage: room.ctx.storage }));
}

/** Fires the room's alarm now, if it has one. */
export function runDurableObjectAlarm(stub: Stub): Promise<boolean> {
  return inRoom(ports, stub.kind, stub.name, async (room, run) => {
    if (run.meta.alarm === null) return false;
    run.meta.alarm = null;
    await room.onAlarm();
    return true;
  });
}
