// The solo pad relay (spec game-room-play): a phone pad for an office that has no shared room. The
// Mac's page hosts the games itself (web/src/office/games/localHost.ts); this Durable Object, named
// by a relay id the page keeps, only passes messages between that page and its phones.
//
// - Host: the page. Its first message is `r-hello` with a key; the first host keeps the relay (its
//   SHA-256 is stored) and later ones must bring the same key, else `r-bye taken`. A second socket
//   with the key replaces the first. The host asks for pad codes (`g-pad-code`, single use, 2 min,
//   `<relayId>.<secret>` like an office's), sends the pad's view (`r-view`) and its game's events
//   (`r-event`), and gets the pad count (`r-pads`) and the pads' throws, aims and strokes (`r-input`).
// - Pad: the phone, speaking the office's pad protocol (pad-hello / pad-resume, pad-ok, pad-view,
//   pad-event, pad-bye). While the host is away its pads see the last view, "Waiting for your Mac".
// - Ghosts: everyone pings every 2 s (answered without waking the object); an alarm every 5 s,
//   while anyone is connected, closes sockets silent for `RELAY_SILENT_MS` and ones that never said
//   hello. That is longer than an office's: a Mac app behind other windows, or a phone whose screen
//   dimmed for a moment, has its timers slowed, and a closed socket already says it left at once.
// - Limits: the office room's per-socket rate and size limits (a host may send bigger frames), and
//   at most `RELAY_PADS_MAX` pads (a new one replaces the oldest).

import { type Connection, Server } from "partyserver";
import {
  CLOSE,
  codeHint,
  HELLO_TIMEOUT_MS,
  PAD_CODE_MS,
  type PadClientMessage,
  type PadServerMessage,
  type PadView,
  parsePadClientMessage,
  parseRelayHostMessage,
  PING,
  PONG,
  RELAY_HOST_FRAME_MAX,
  RELAY_PADS_MAX,
  type RelayServerMessage,
} from "@polly/net";
import { admit, createLimiter, type Limiter } from "./limits";
import { sameHex, sha256Hex } from "./owner";

type RelayConn =
  | { role: "new"; at: number }
  | { role: "host"; at: number; last: number; closed?: true }
  | { role: "pad"; at: number; token: string; last: number; closed?: true };
type Conn = Connection<RelayConn>;
const stateOf = (c: Conn): RelayConn | null => c.state as RelayConn | null;

const ALARM_MS = 5000;
/** A socket this long without a ping or a message has gone. */
export const RELAY_SILENT_MS = 30_000;
/** The close code after a `pad-bye` (as the office room). */
const PAD_CLOSE = 4010;
/** A host asks for a pad code at most this often. */
export const RELAY_CODE_EVERY_MS = 2000;
/** Sockets a relay holds: a host (and its replacement), the pads, and a few still saying hello. */
const MAX_SOCKETS = RELAY_PADS_MAX + 6;

const randomHex = (bytes: number): string => {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
};

const waitingView = (last: PadView | null): PadView =>
  last ? { ...last, ownerHere: false, myTurn: false } : { t: "pad-view", mode: "idle", line: "Waiting for your Mac", myTurn: false, ownerHere: false };

export class PadRelay extends Server<Env> {
  static options = { hibernate: true };

  private keyHash: string | null = null;
  private hostName = "You";
  private lastView: PadView | null = null;
  private lastCode = 0;
  private limiters = new Map<string, Limiter>();

  async onStart() {
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    const got = await this.ctx.storage.get<string | PadView>(["key", "name", "view"]);
    this.keyHash = (got.get("key") as string | undefined) ?? null;
    this.hostName = (got.get("name") as string | undefined) ?? "You";
    this.lastView = (got.get("view") as PadView | undefined) ?? null;
  }

  async onRequest(): Promise<Response> {
    return new Response("Not found", { status: 404 });
  }

  async onConnect(conn: Conn) {
    if ([...this.getConnections()].length > MAX_SOCKETS) return this.close(conn, CLOSE.full, "full");
    conn.setState({ role: "new", at: Date.now() });
    await this.ensureAlarm();
  }

  async onMessage(conn: Conn, message: string | ArrayBuffer | ArrayBufferView) {
    const now = Date.now();
    const size = typeof message === "string" ? message.length : message.byteLength;
    let limiter = this.limiters.get(conn.id);
    if (!limiter) this.limiters.set(conn.id, (limiter = createLimiter(now)));
    const st = stateOf(conn);
    const verdict = admit(limiter, size, now, st?.role === "host" || st?.role === "new" ? RELAY_HOST_FRAME_MAX : undefined);
    if (verdict === "close-big") return this.close(conn, CLOSE.tooBig, "too-big");
    if (verdict === "close-fast") return this.close(conn, CLOSE.tooFast, "too-fast");
    if (verdict === "drop" || typeof message !== "string" || !st) return;

    if (st.role === "new") {
      const hm = parseRelayHostMessage(message);
      if (hm?.t === "r-hello") return void this.hostJoin(conn, hm.key, hm.name, now);
      const pm = parsePadClientMessage(message);
      if (pm && (pm.t === "pad-hello" || pm.t === "pad-resume")) return void this.padJoin(conn, pm, now);
      return this.close(conn, CLOSE.badHello, "bad-hello");
    }
    if (now - st.last > 1000) conn.setState({ ...st, last: now });

    if (st.role === "host") {
      const hm = parseRelayHostMessage(message);
      if (!hm) return;
      if (hm.t === "g-pad-code") return void this.padCode(conn, now);
      if (hm.t === "r-view") {
        this.lastView = hm.v;
        void this.ctx.storage.put("view", hm.v);
        return this.toPads({ ...hm.v, ownerHere: true });
      }
      if (hm.t === "r-event") return this.toPads({ t: "pad-event", st: hm.st, ev: hm.ev });
      return;
    }

    const pm = parsePadClientMessage(message);
    if (!pm || (pm.t !== "g-act" && pm.t !== "g-aim")) return;
    this.toHost({ t: "r-input", m: pm });
  }

  onClose(conn: Conn) {
    this.gone(conn);
  }

  onError(conn: Conn) {
    this.gone(conn);
  }

  async onAlarm() {
    const now = Date.now();
    let open = 0;
    for (const c of this.getConnections<RelayConn>()) {
      const st = stateOf(c);
      if (!st) continue;
      if (st.role === "new") {
        if (now - st.at > HELLO_TIMEOUT_MS) this.close(c, CLOSE.helloTimeout, "hello timeout");
        else open++;
        continue;
      }
      const pinged = this.ctx.getWebSocketAutoResponseTimestamp(c)?.getTime() ?? 0;
      if (now - Math.max(st.last, pinged) > RELAY_SILENT_MS) {
        this.gone(c);
        this.close(c, CLOSE.silent, "silent");
      } else open++;
    }
    if (open > 0) await this.ctx.storage.setAlarm(now + ALARM_MS);
  }

  // --- the host ---------------------------------------------------------------------------------

  private async hostJoin(conn: Conn, key: string, name: string, now: number) {
    const hash = await sha256Hex(key);
    if (stateOf(conn)?.role !== "new") return;
    if (this.keyHash && !sameHex(hash, this.keyHash)) {
      this.send(conn, { t: "r-bye", why: "taken" });
      return this.close(conn, PAD_CLOSE, "taken");
    }
    if (!this.keyHash) this.keyHash = hash;
    this.hostName = name;
    await this.ctx.storage.put({ key: this.keyHash, name });
    // The same page coming back: its old socket goes quietly.
    for (const c of this.getConnections<RelayConn>()) {
      const os = stateOf(c);
      if (c.id !== conn.id && os?.role === "host" && !os.closed) {
        c.setState({ ...os, closed: true });
        this.close(c, CLOSE.replaced, "replaced");
      }
    }
    conn.setState({ role: "host", at: now, last: now });
    this.send(conn, { t: "r-ok" });
    this.send(conn, { t: "r-pads", n: this.padCount() });
    console.log(`[relay ${codeHint(this.name)}] host in, ${this.padCount()} pads`);
  }

  private async padCode(conn: Conn, now: number) {
    if (now - this.lastCode < RELAY_CODE_EVERY_MS) return;
    this.lastCode = now;
    const secret = randomHex(16);
    const exp = now + PAD_CODE_MS;
    await this.ctx.storage.put(`padcode:${secret}`, { exp, used: false });
    this.send(conn, { t: "g-pad-code", code: `${this.name}.${secret}`, exp });
  }

  private host(): Conn | null {
    for (const c of this.getConnections<RelayConn>()) {
      const st = stateOf(c);
      if (st?.role === "host" && !st.closed) return c;
    }
    return null;
  }

  private toHost(msg: RelayServerMessage) {
    const h = this.host();
    if (h) this.send(h, msg);
  }

  // --- pads -------------------------------------------------------------------------------------

  private padCount(): number {
    let n = 0;
    for (const c of this.getConnections<RelayConn>()) {
      const st = stateOf(c);
      if (st?.role === "pad" && !st.closed) n++;
    }
    return n;
  }

  private async padJoin(conn: Conn, pm: Extract<PadClientMessage, { t: "pad-hello" | "pad-resume" }>, now: number) {
    let token: string;
    if (pm.t === "pad-hello") {
      const key = `padcode:${pm.secret}`;
      const c = await this.ctx.storage.get<{ exp: number; used: boolean }>(key);
      if (!c || now > c.exp) {
        if (c) await this.ctx.storage.delete(key);
        return this.padBye(conn, "expired");
      }
      if (c.used) return this.padBye(conn, "used");
      await this.ctx.storage.put(key, { ...c, used: true });
      token = randomHex(16);
      const tokens = (await this.ctx.storage.get<string[]>("padtokens")) ?? [];
      const keep = [...tokens, token].slice(-8);
      await this.ctx.storage.put({ [`pad:${token}`]: true, padtokens: keep });
      const dropped = tokens.filter((t) => !keep.includes(t));
      if (dropped.length) await this.ctx.storage.delete(dropped.map((t) => `pad:${t}`));
    } else {
      if (!(await this.ctx.storage.get<boolean>(`pad:${pm.token}`))) return this.padBye(conn, "expired");
      token = pm.token;
    }
    if (stateOf(conn)?.role !== "new") return;
    // The same pad reconnecting, or one pad too many: the old socket goes.
    const pads = [...this.getConnections<RelayConn>()].filter((c) => {
      const os = stateOf(c);
      return c.id !== conn.id && os?.role === "pad" && !os.closed;
    });
    for (const c of pads) {
      const os = stateOf(c) as Extract<RelayConn, { role: "pad" }>;
      if (os.token === token) {
        c.setState({ ...os, closed: true });
        this.close(c, CLOSE.replaced, "replaced");
      }
    }
    const left = pads.filter((c) => !(stateOf(c) as Extract<RelayConn, { role: "pad" }>).closed).sort((a, b) => (stateOf(a)!.at ?? 0) - (stateOf(b)!.at ?? 0));
    while (left.length >= RELAY_PADS_MAX) {
      const c = left.shift()!;
      const os = stateOf(c) as Extract<RelayConn, { role: "pad" }>;
      c.setState({ ...os, closed: true });
      this.close(c, CLOSE.replaced, "replaced");
    }
    conn.setState({ role: "pad", at: now, token, last: now });
    this.send(conn, { t: "pad-ok", token, name: this.hostName });
    this.send(conn, this.host() ? (this.lastView ? { ...this.lastView, ownerHere: true } : { t: "pad-view", mode: "idle", line: "Join a game in the Game Room", myTurn: false, ownerHere: true }) : waitingView(this.lastView));
    this.toHost({ t: "r-pads", n: this.padCount() });
  }

  private padBye(conn: Conn, why: Extract<PadServerMessage, { t: "pad-bye" }>["why"]) {
    this.send(conn, { t: "pad-bye", why });
    this.close(conn, PAD_CLOSE, why);
  }

  private toPads(msg: PadServerMessage) {
    const raw = JSON.stringify(msg);
    for (const c of this.getConnections<RelayConn>()) {
      const st = stateOf(c);
      if (st?.role !== "pad" || st.closed) continue;
      try {
        c.send(raw);
      } catch {
        // Closing.
      }
    }
  }

  // --- helpers ----------------------------------------------------------------------------------

  /** A socket went: a host's pads wait for the Mac, a pad's host hears the new count. Once each. */
  private gone(conn: Conn) {
    this.limiters.delete(conn.id);
    const st = stateOf(conn);
    if (!st || st.role === "new" || st.closed) return;
    conn.setState({ ...st, closed: true });
    if (st.role === "host") {
      if (!this.host()) this.toPads(waitingView(this.lastView));
    } else this.toHost({ t: "r-pads", n: this.padCount() });
  }

  private async ensureAlarm() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + ALARM_MS);
  }

  private send(conn: Conn, msg: PadServerMessage | RelayServerMessage) {
    try {
      conn.send(JSON.stringify(msg));
    } catch {
      // Closing; its close handler cleans up.
    }
  }

  private close(conn: Conn, code: number, reason: string) {
    try {
      conn.close(code, reason);
    } catch {
      // Already closed.
    }
  }
}
