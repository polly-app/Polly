// A socket to the Polly server (an office, a solo pad relay, a phone pad): a PartySocket, which
// reconnects with backoff on its own, plus what API Gateway needs from a page (shared/net/frames):
//
// - `closing` is read and handed to the close listeners as the close's code.
// - An incoming `frame-ref` is fetched and handed on as the message, in order with the rest.
// - A message over FRAME_MAX is uploaded (when `bigFrames` says where) and sent as a `frame-ref`.

import { PartySocket } from "partysocket";
import { FRAME_MAX, parseSocketControl } from "../../shared/net";

type Listener<E> = (e: E) => void;
/** An upload that takes longer is given up, so the messages behind it are not held for long. */
const UPLOAD_MS = 15_000;

export type ServerSocketOptions = {
  host: string;
  party: "office" | "pad-relay";
  room: string;
  /** For a message over a frame: the office code and this person's resume token, or null. */
  bigFrames?: () => { code: string; resume: string } | null;
};

export class ServerSocket {
  private readonly s: PartySocket;
  private readonly opens: Listener<void>[] = [];
  private readonly messages: Listener<{ data: string }>[] = [];
  private readonly closes: Listener<{ code: number }>[] = [];
  /** Incoming messages, in order, while a frame is fetched. */
  private inbound: Promise<void> = Promise.resolve();
  /** Outgoing messages, in order, while a frame is uploaded. */
  private outbound: Promise<void> = Promise.resolve();
  private closingCode: number | null = null;

  constructor(private readonly opts: ServerSocketOptions) {
    this.s = new PartySocket({ host: opts.host, party: opts.party, room: opts.room, maxRetries: Infinity, minReconnectionDelay: 500, maxReconnectionDelay: 8000 });
    this.s.addEventListener("open", () => {
      this.closingCode = null;
      this.opens.forEach((l) => l());
    });
    this.s.addEventListener("message", (e: MessageEvent) => {
      if (typeof e.data !== "string") return;
      const data = e.data;
      const control = parseSocketControl(data);
      if (control?.t === "closing") {
        this.closingCode = control.code;
        return;
      }
      this.inbound = this.inbound.then(async () => {
        let text = data;
        if (control?.t === "frame-ref") {
          try {
            text = await (await fetch(control.url)).text();
          } catch {
            return; // Gone or unreachable: the message is lost, as a dropped frame would be.
          }
        }
        this.messages.forEach((l) => l({ data: text }));
      });
    });
    this.s.addEventListener("close", (e: CloseEvent) => {
      // The server's own code, from `closing`, when it sent one.
      const code = this.closingCode ?? e.code;
      this.closingCode = null;
      this.inbound = this.inbound.then(() => this.closes.forEach((l) => l({ code })));
    });
  }

  get readyState(): number {
    return this.s.readyState;
  }

  addEventListener(type: "open", l: Listener<void>): void;
  addEventListener(type: "message", l: Listener<{ data: string }>): void;
  addEventListener(type: "close", l: Listener<{ code: number }>): void;
  addEventListener(type: "open" | "message" | "close", l: Listener<never>) {
    if (type === "open") this.opens.push(l as Listener<void>);
    else if (type === "message") this.messages.push(l as Listener<{ data: string }>);
    else this.closes.push(l as Listener<{ code: number }>);
  }

  send(data: string) {
    if (data.length <= FRAME_MAX) {
      // Behind an upload: wait for it, so messages keep their order.
      this.outbound = this.outbound.then(() => {
        if (this.s.readyState === WebSocket.OPEN) this.s.send(data);
      });
      return;
    }
    const auth = this.opts.bigFrames?.();
    if (!auth) {
      // Nowhere to upload: sent whole, for the server to take or drop as it does today.
      this.outbound = this.outbound.then(() => {
        if (this.s.readyState === WebSocket.OPEN) this.s.send(data);
      });
      return;
    }
    this.outbound = this.outbound.then(async () => {
      try {
        const size = new TextEncoder().encode(data).length;
        const signal = AbortSignal.timeout(UPLOAD_MS);
        const res = await fetch(`${this.opts.host}/api/frames`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: auth.code, resume: auth.resume, size }), signal });
        // A server with no uploads (the Cloudflare Worker, until the cut-over) takes big frames whole.
        if (res.status === 404) {
          if (this.s.readyState === WebSocket.OPEN) this.s.send(data);
          return;
        }
        if (!res.ok) return;
        const { key, url } = (await res.json()) as { key: string; url: string };
        if (!(await fetch(url, { method: "PUT", body: data, signal })).ok) return;
        if (this.s.readyState === WebSocket.OPEN) this.s.send(JSON.stringify({ t: "frame-ref", key }));
      } catch {
        // Not sent: as if the socket had dropped it.
      }
    });
  }

  close(code?: number, reason?: string) {
    this.s.close(code, reason);
  }
}
