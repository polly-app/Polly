// A small WebSocket test client for any `{ t }` JSON protocol (office or match sockets).

import { SELF } from "./harness";
import type { TestSocket } from "./harness";

export const ORIGIN = "https://polly.test";

type Msg = { t: string } & Record<string, unknown>;

export type Sock<M extends Msg = Msg> = {
  ws: TestSocket;
  inbox: M[];
  next<T extends M["t"]>(t: T, ms?: number, where?: (m: Extract<M, { t: T }>) => boolean): Promise<Extract<M, { t: T }>>;
  /** Everything of type `t` that arrives within `ms`. */
  collect<T extends M["t"]>(t: T, ms: number): Promise<Extract<M, { t: T }>[]>;
  closed: Promise<{ code: number; reason: string }>;
  send(m: unknown): void;
};

export async function open<M extends Msg = Msg>(path: string): Promise<Sock<M>> {
  const res = await SELF.fetch(`${ORIGIN}${path}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket;
  if (!ws) throw new Error(`no socket (${res.status})`);
  ws.accept();
  const inbox: M[] = [];
  const waiters: (() => void)[] = [];
  ws.addEventListener("message", (e: MessageEvent) => {
    if (typeof e.data === "string" && e.data !== "pong") inbox.push(JSON.parse(e.data) as M);
    waiters.splice(0).forEach((w) => w());
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) => ws.addEventListener("close", (e: CloseEvent) => resolve({ code: e.code, reason: e.reason })));
  const sock: Sock<M> = {
    ws,
    inbox,
    closed,
    send: (m) => ws.send(typeof m === "string" ? m : JSON.stringify(m)),
    next(t, ms = 3000, where = () => true) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timed out waiting for ${t}`)), ms);
        const check = () => {
          const i = inbox.findIndex((m) => m.t === t && where(m as never));
          if (i >= 0) {
            clearTimeout(timer);
            resolve(inbox.splice(i, 1)[0] as never);
          } else waiters.push(check);
        };
        check();
      });
    },
    async collect(t, ms) {
      inbox.splice(0, inbox.length, ...inbox.filter((m) => m.t !== t));
      await new Promise((r) => setTimeout(r, ms));
      const got = inbox.filter((m) => m.t === t);
      inbox.splice(0, inbox.length, ...inbox.filter((m) => m.t !== t));
      return got as never;
    },
  };
  return sock;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
