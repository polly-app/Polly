// One shared office: a PartyServer Durable Object named by its invite code, with hibernation on.
//
// - Created flag: set only by `POST /api/offices` (through `onRequest`). A connect to an office
//   that was never made is refused, so joining never makes an office.
// - Join: the first message must be `hello` within 5 s. The person gets an id and a resume token,
//   kept on the connection (`setState` survives hibernation), a `welcome` with everyone present,
//   and the others get `joined`. A hello carrying a known resume token takes over that id and
//   closes the old socket quietly, so a reconnect never shows a person twice.
// - State: kept on the connection and marked dirty in memory; one `batch` per 100 ms tick goes to
//   everyone. With nobody moving no timer runs and the object can hibernate.
// - Owner (protocol.ts, "office owner"): the room keeps the SHA-256 of the owner key it was made
//   with. A hello with the key joins as the owner, who alone may `remove` a person or ask for a
//   `new-link`: a fresh office with the same owner, which everyone present is `moved` to, while
//   this one forgets everything and refuses every connect from then on.
// - Ghosts: clients ping every 2 s and the runtime answers "pong" without waking the object. An
//   alarm every 5 s, while anyone is connected, closes sockets silent for 6 s and says `left`.

import { type Connection, type ConnectionContext, getServerByName, Server } from "partyserver";
import {
  CLOSE,
  type ClientMessage,
  codeHint,
  type ErrorCode,
  HELLO_TIMEOUT_MS,
  makeCode,
  MAX_PEOPLE,
  NEW_LINKS_PER_HOUR,
  MAX_SOCKETS,
  parseClientMessage,
  type Peer,
  PING,
  PONG,
  PROTOCOL_VERSION,
  type PeerState,
  type ServerMessage,
  SILENT_MS,
  TICK_MS,
  type Look,
} from "@polly/net";
import { admit, createLimiter, type Limiter } from "./limits";
// Voice and boardroom (spec voice-and-boardroom).
import { BOARDROOM_SPACE, type VoiceClientMessage } from "@polly/net";
import { type Redeemed, Tickets } from "./voice";
// meetings: the one meeting an office holds (meeting.ts)
import { type MeetingServerMessage, parseMeetingClientMessage } from "@polly/net";
import { OfficeMeeting } from "./meeting";
// game-room-server: the Game Room's stations and the phone pads (games.ts)
import { type GameServerMessage, type PadClientMessage, type PadServerMessage, parseGameClientMessage, parsePadClientMessage } from "@polly/net";
import { OfficeGames } from "./games";
import { sameHex, sha256Hex } from "./owner";

/** What each socket carries across hibernation (must stay well under PartyServer's 2 KB). */
type ConnState =
  | { joined: false; at: number; pad?: undefined }
  // game-room-server: a phone pad, acting only for its owner; never a person, never in presence.
  | { joined: false; at: number; pad: true; owner: string; token: string; last: number; closed?: true }
  | { joined: true; id: string; name: string; look: Look; s: PeerState | null; resume: string; last: number; quiet?: boolean; pad?: undefined; owner?: true };

type Conn = Connection<ConnState>;
/** The connection's state, typed: PartyServer hands it back as a deep-readonly copy. */
const stateOf = (c: Connection<ConnState>): ConnState | null => c.state as ConnState | null;
type Joined = Extract<ConnState, { joined: true }>;
type PadConn = Extract<ConnState, { pad: true }>;
/** The state of a joined person still counted as here (not replaced or gone), else null. */
const present = (c: Connection<ConnState>): Joined | null => {
  const st = stateOf(c);
  return st?.joined && !st.quiet ? st : null;
};

const ALARM_MS = 5000;
const HOUR = 3_600_000;
/** game-room-server: the close code after a `pad-bye`. */
const PAD_CLOSE = 4010;

const randomId = (bytes: number): string => {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
};

/** Where a browser's office key keeps its last id, and the list of keys kept (oldest first, capped). */
const clientKeyStore = (key: string) => `ck:${key}`;
const CLIENT_KEYS = "ck-list";
const MAX_CLIENT_KEYS = 200;

export class OfficeRoom extends Server<Env> {
  static options = { hibernate: true };

  private created = false;
  /** SHA-256 (hex) of the owner key, or null for an office made before owners. */
  private ownerHash: string | null = null;
  /** Replaced by a new link: every connect is refused with `moved`. */
  private moved = false;
  private moving = false;
  /** Changes since the last broadcast, by person id. Empty after a wake from hibernation. */
  private dirty = new Map<string, PeerState>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private limiters = new Map<string, Limiter>();
  /** A feature's message (the meeting's, the games') to one person, or to everyone. */
  private sendFeature(msg: MeetingServerMessage | GameServerMessage, to?: string) {
    const raw = JSON.stringify(msg);
    for (const c of this.getConnections<ConnState>()) {
      const p = present(c);
      if (!p || (to !== undefined && p.id !== to)) continue;
      try {
        c.send(raw);
      } catch {
        // Closing; its close handler cleans up.
      }
    }
  }

  // meetings --------------------------------------------------------------------------------------
  private meetingKeeper: OfficeMeeting | null = null;
  private meeting(): OfficeMeeting {
    this.meetingKeeper ??= new OfficeMeeting({
      storage: this.ctx.storage,
      people: () => this.people().map((p) => ({ id: p.id, name: p.name, s: p.s })),
      sendTo: (id, msg) => this.sendFeature(msg, id),
      broadcast: (msg) => this.sendFeature(msg),
    });
    return this.meetingKeeper;
  }
  // -----------------------------------------------------------------------------------------------

  // game-room-server ------------------------------------------------------------------------------
  private gamesKeeper: OfficeGames | null = null;
  private games(): OfficeGames {
    this.gamesKeeper ??= new OfficeGames({
      storage: this.ctx.storage,
      people: () => this.people().map((p) => ({ id: p.id, name: p.name, s: p.s })),
      sendTo: (id, msg) => this.sendFeature(msg, id),
      broadcast: (msg) => this.sendFeature(msg),
      padSend: (owner, msg) => this.padSend(owner, msg),
      code: () => this.name,
    });
    return this.gamesKeeper;
  }
  // -----------------------------------------------------------------------------------------------

  // --- voice and boardroom (spec voice-and-boardroom) ---
  /** LiveKit tickets, single use, 60 s. */
  private tickets = new Tickets();
  /** Who shares a screen onto the boardroom display, or null. In storage, so hibernation keeps it. */
  private screenHolder: string | null = null;

  async onStart() {
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    this.created = (await this.ctx.storage.get<boolean>("created")) === true;
    this.moved = (await this.ctx.storage.get<boolean>("moved")) === true;
    this.ownerHash = (await this.ctx.storage.get<string>("owner")) ?? null;
    this.screenHolder = (await this.ctx.storage.get<string>("screen")) ?? null;
    await this.meeting().load(Date.now()); // meetings
    await this.games().load(Date.now()); // game-room-server
  }

  async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname.endsWith("/create")) {
      if (this.created || this.moved) return Response.json({ error: "exists" }, { status: 409 });
      let body: Record<string, unknown> = {};
      try {
        const v: unknown = await request.json();
        if (typeof v === "object" && v !== null) body = v as Record<string, unknown>;
      } catch {
        // No body: an office with no owner.
      }
      const owner = typeof body.owner === "string" && /^[0-9a-f]{64}$/.test(body.owner) ? body.owner : null;
      const links = Array.isArray(body.links) ? body.links.filter((t): t is number => typeof t === "number").slice(-NEW_LINKS_PER_HOUR) : [];
      await this.ctx.storage.put({ created: true, ...(owner ? { owner } : {}), ...(links.length ? { links } : {}) });
      this.created = true;
      this.ownerHash = owner;
      return Response.json({ ok: true });
    }
    return new Response("Not found", { status: 404 });
  }

  async onConnect(conn: Conn, _ctx: ConnectionContext) {
    if (this.moved) return this.refuse(conn, "moved", CLOSE.moved);
    if (!this.created) return this.refuse(conn, "no-office", CLOSE.noOffice);
    if ([...this.getConnections()].length > MAX_SOCKETS) return this.refuse(conn, "full", CLOSE.full);
    conn.setState({ joined: false, at: Date.now() });
    await this.meeting().checkGrace(Date.now()); // meetings: a long-empty meeting ends on the next visit
    await this.ensureAlarm();
  }

  async onMessage(conn: Conn, message: string | ArrayBuffer | ArrayBufferView) {
    const now = Date.now();
    const size = typeof message === "string" ? message.length : message.byteLength;
    let limiter = this.limiters.get(conn.id);
    if (!limiter) this.limiters.set(conn.id, (limiter = createLimiter(now)));
    const st = stateOf(conn);
    // meeting-agent: the meeting's host may send bigger frames (its agent's boards).
    const cap = st?.joined && !st.quiet ? this.meeting().frameCap(st.id) : undefined;
    const verdict = admit(limiter, size, now, cap);
    if (verdict === "close-big") return this.refuse(conn, "too-big", CLOSE.tooBig);
    if (verdict === "close-fast") return this.refuse(conn, "too-fast", CLOSE.tooFast);
    if (verdict === "drop" || typeof message !== "string") return;

    if (!st) return;
    // game-room-server: a phone pad's socket, and pairing before any hello.
    if (st.pad) return this.onPad(conn, st, message, now);
    if (!st.joined) {
      const pm = parsePadClientMessage(message);
      if (pm && (pm.t === "pad-hello" || pm.t === "pad-resume")) return void this.padJoin(conn, pm, now);
    }
    if (st.joined && !st.quiet) {
      const gm = parseGameClientMessage(message);
      if (gm) return this.games().onMessage(st.id, st.name, st.s, gm, now);
    }
    // meetings: meeting messages from a joined person.
    if (st.joined && !st.quiet) {
      const mm = parseMeetingClientMessage(message);
      if (mm) return this.meeting().onMessage(conn.id, st.id, st.name, st.s, mm, now);
    }
    const msg = parseClientMessage(message);
    if (!msg) {
      if (!st.joined) this.refuse(conn, "bad-hello", CLOSE.badHello);
      return;
    }
    if (!st.joined) {
      if (msg.t !== "hello") return this.refuse(conn, "bad-hello", CLOSE.badHello);
      return void this.join(conn, msg, now);
    }
    if (msg.t === "state") this.takeState(conn, st, msg.s, now);
    else if (msg.t === "remove") this.remove(st, msg.id);
    else if (msg.t === "new-link") void this.newLink(conn, st, now);
    else if (msg.t !== "hello") this.onVoice(conn, st, msg);
  }

  onClose(conn: Conn) {
    this.padGone(conn); // game-room-server
    this.limiters.delete(conn.id);
    this.meetingKeeper?.dropSocket(conn.id);
    this.tickets.drop(conn.id);
    this.goodbye(conn);
  }

  onError(conn: Conn) {
    this.padGone(conn); // game-room-server
    this.limiters.delete(conn.id);
    this.meetingKeeper?.dropSocket(conn.id);
    this.tickets.drop(conn.id);
    this.goodbye(conn);
  }

  async onAlarm() {
    if (this.moved) return;
    const now = Date.now();
    let open = 0;
    for (const conn of this.getConnections<ConnState>()) {
      const st = stateOf(conn);
      if (!st) continue;
      // game-room-server: pads ping like people; silent ones close.
      if (st.pad) {
        const pinged = this.ctx.getWebSocketAutoResponseTimestamp(conn)?.getTime() ?? 0;
        if (now - Math.max(st.last, pinged) > SILENT_MS) this.close(conn, CLOSE.silent, "silent");
        else open++;
        continue;
      }
      if (!st.joined) {
        if (now - st.at > HELLO_TIMEOUT_MS) this.close(conn, CLOSE.helloTimeout, "hello timeout");
        else open++;
        continue;
      }
      const pinged = this.ctx.getWebSocketAutoResponseTimestamp(conn)?.getTime() ?? 0;
      if (now - Math.max(st.last, pinged) > SILENT_MS) {
        this.goodbye(conn);
        this.close(conn, CLOSE.silent, "silent");
      } else open++;
    }
    await this.meeting().checkGrace(now); // meetings: ends 60 s after the hall empties
    this.gamesKeeper?.tick(now); // game-room-server: a backstop for the game timer
    if (open > 0) await this.ctx.storage.setAlarm(now + ALARM_MS);
  }

  // --- helpers -----------------------------------------------------------------------------------

  private async join(conn: Conn, hello: Extract<ClientMessage, { t: "hello" }>, now: number) {
    if (hello.v !== PROTOCOL_VERSION) return this.refuse(conn, "bad-version", CLOSE.badVersion);
    const owner = !!hello.owner && !!this.ownerHash && sameHex(await sha256Hex(hello.owner), this.ownerHash);
    // The socket may have gone, or the office moved, while the key was hashed.
    if (this.moved || stateOf(conn)?.joined !== false) return;

    let id: string | null = null;
    if (hello.resume) {
      for (const other of this.getConnections<ConnState>()) {
        const os = stateOf(other);
        if (other.id !== conn.id && os?.joined && os.resume === hello.resume) {
          id = os.id;
          other.setState({ ...os, quiet: true });
          this.close(other, CLOSE.replaced, "replaced");
        }
      }
    }
    // Back after a reload or a closed tab: the browser's key gives the id it had (so the meeting
    // still knows them), unless that id is live in another tab (only a resume takes a socket over).
    // A second tab with the key gets its own id and leaves the key's id as it was.
    let keyed: string | undefined;
    if (hello.key) {
      keyed = await this.ctx.storage.get<string>(clientKeyStore(hello.key));
      if (this.moved || stateOf(conn)?.joined !== false) return;
      if (!id && keyed && !this.people().some((p) => p.id === keyed)) id = keyed;
    }
    if (!id && this.people().length >= MAX_PEOPLE) return this.refuse(conn, "full", CLOSE.full);

    id ??= randomId(6);
    if (hello.key && (!keyed || keyed === id)) void this.rememberKey(hello.key, id);
    const resume = randomId(16);
    conn.setState({ joined: true, id, name: hello.name, look: hello.look, s: null, resume, last: now, ...(owner ? { owner: true as const } : {}) });
    const peers = this.people().filter((p) => p.id !== id);
    this.send(conn, { t: "welcome", selfId: id, resume, peers, serverTime: now, ...(owner ? { owner: true as const } : {}) });
    this.sendAll({ t: "joined", peer: { id, name: hello.name, look: hello.look, s: null, ...(owner ? { owner: true as const } : {}) } }, conn.id);
    if (this.screenHolder) this.send(conn, { t: "screen", holder: this.screenHolder });
    this.meeting().welcome(id); // meetings
    this.games().welcome(id); // game-room-server
    console.log(`[office ${codeHint(this.name)}] join, ${peers.length + 1} in`);
  }

  private takeState(conn: Conn, st: Joined, s: PeerState, now: number) {
    if (st.s && s.seq <= st.s.seq) return;
    conn.setState({ ...st, s, last: now });
    this.dirty.set(st.id, s);
    if (this.screenHolder === st.id && !inBoardroomSpace(s)) this.setScreen(null);
    this.meeting().moved(now); // meetings: who is in the hall
    this.games().moved(now); // game-room-server: the drawing corner, lobbies off the floor
    this.flushTimer ??= setTimeout(() => this.flush(), TICK_MS);
  }

  private flush() {
    this.flushTimer = null;
    if (this.dirty.size === 0) return;
    const msg: ServerMessage = { t: "batch", serverTime: Date.now(), states: [...this.dirty] };
    this.dirty.clear();
    this.sendAll(msg);
  }

  /** Keeps a browser's key with its id (the oldest keys go past the cap). */
  private async rememberKey(key: string, id: string) {
    const list = (await this.ctx.storage.get<string[]>(CLIENT_KEYS)) ?? [];
    const next = [...list.filter((k) => k !== key), key];
    const drop = next.length > MAX_CLIENT_KEYS ? next.splice(0, next.length - MAX_CLIENT_KEYS) : [];
    if (this.moved) return;
    await this.ctx.storage.put({ [clientKeyStore(key)]: id, [CLIENT_KEYS]: next });
    if (drop.length) await this.ctx.storage.delete(drop.map(clientKeyStore));
  }

  /** Tells the others a person left, once; quiet sockets (replaced by a resume) say nothing. */
  private goodbye(conn: Conn) {
    const st = stateOf(conn);
    if (!st?.joined || st.quiet) return;
    conn.setState({ ...st, quiet: true });
    this.dirty.delete(st.id);
    // A resumed socket with the same id may still be here: then the person did not leave.
    const stillHere = [...this.getConnections<ConnState>()].some((c) => c.id !== conn.id && present(c)?.id === st.id);
    if (!stillHere) {
      this.sendAll({ t: "left", id: st.id }, conn.id);
      if (this.screenHolder === st.id) this.setScreen(null);
      this.meeting().gone(st.id, Date.now()); // meetings
      this.games().gone(st.id, Date.now()); // game-room-server
      this.padsOwnerLeft(st.id);
    }
  }

  /** Everyone joined, one entry per person id. */
  private people(): Peer[] {
    const out = new Map<string, Peer>();
    for (const c of this.getConnections<ConnState>()) {
      const st = stateOf(c);
      if (st?.joined && !st.quiet) out.set(st.id, { id: st.id, name: st.name, look: st.look, s: st.s, ...(st.owner ? { owner: true as const } : {}) });
    }
    return [...out.values()];
  }

  // --- office owner ------------------------------------------------------------------------------

  /** The owner takes a person out: every socket of theirs is closed with `removed`. */
  private remove(by: Joined, id: string) {
    if (!by.owner || id === by.id) return;
    for (const c of this.getConnections<ConnState>()) {
      const p = present(c);
      if (p?.id === id && !p.owner) this.refuse(c, "removed", CLOSE.removed);
    }
  }

  /** The owner replaces the invite link: a fresh office, everyone here moved to it, this one closed. */
  private async newLink(conn: Conn, by: Joined, now: number) {
    if (!by.owner || !this.ownerHash || this.moving || this.moved) return;
    const links = ((await this.ctx.storage.get<number[]>("links")) ?? []).filter((t) => now - t < HOUR);
    if (links.length >= NEW_LINKS_PER_HOUR) return this.send(conn, { t: "error", code: "link-limit" });
    this.moving = true;
    try {
      const code = makeCode();
      const next = await getServerByName(this.env.Office, code);
      const made = await next.fetch(
        new Request(`https://office/parties/office/${code}/create`, { method: "POST", body: JSON.stringify({ owner: this.ownerHash, links: [...links, now] }) }),
      );
      if (!made.ok) return;
      this.moved = true;
      const moved = JSON.stringify({ t: "moved", code } satisfies ServerMessage);
      for (const c of this.getConnections<ConnState>()) {
        const st = stateOf(c);
        if (st?.pad) {
          c.setState({ ...st, closed: true });
          this.padBye(c, "expired");
          continue;
        }
        if (st?.joined) {
          c.setState({ ...st, quiet: true });
          if (!st.quiet) {
            try {
              c.send(moved);
            } catch {
              // Closing.
            }
          }
        }
        this.close(c, CLOSE.moved, "moved");
      }
      // Nothing of this office is kept: chat, boards, games, pads and the owner all go.
      this.meetingKeeper = null;
      this.gamesKeeper = null;
      this.ownerHash = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.put("moved", true);
      console.log(`[office ${codeHint(this.name)}] moved to a new link`);
    } finally {
      this.moving = false;
    }
  }

  private send(conn: Conn, msg: ServerMessage) {
    try {
      conn.send(JSON.stringify(msg));
    } catch {
      // The socket is closing; its close handler cleans up.
    }
  }

  private sendAll(msg: ServerMessage, except?: string) {
    const raw = JSON.stringify(msg);
    for (const c of this.getConnections<ConnState>()) {
      if (c.id === except || !present(c)) continue;
      try {
        c.send(raw);
      } catch {
        // As above.
      }
    }
  }

  private refuse(conn: Conn, code: ErrorCode, closeCode: number) {
    this.send(conn, { t: "error", code });
    this.goodbye(conn);
    this.close(conn, closeCode, code);
  }

  private close(conn: Conn, code: number, reason: string) {
    try {
      conn.close(code, reason);
    } catch {
      // Already closed.
    }
  }

  // --- phone pads (spec game-room-server) --------------------------------------------------------

  private sendJson(conn: Conn, msg: PadServerMessage) {
    try {
      conn.send(JSON.stringify(msg));
    } catch {
      // Closing.
    }
  }

  private padBye(conn: Conn, why: Extract<PadServerMessage, { t: "pad-bye" }>["why"]) {
    this.sendJson(conn, { t: "pad-bye", why });
    this.close(conn, PAD_CLOSE, why);
  }

  /** Pairing: a pad code's secret (once), or a pad token after a reconnect. */
  private async padJoin(conn: Conn, pm: Extract<PadClientMessage, { t: "pad-hello" | "pad-resume" }>, now: number) {
    let owner: string;
    let token: string;
    if (pm.t === "pad-hello") {
      const r = await this.games().redeemPad(pm.secret, now);
      if (typeof r === "string") return this.padBye(conn, r);
      owner = r.owner;
      token = randomId(16);
    } else {
      const known = await this.ctx.storage.get<string>(`pad:${pm.token}`);
      if (!known) return this.padBye(conn, "expired");
      owner = known;
      token = pm.token;
    }
    const person = this.people().find((p) => p.id === owner);
    if (!person) return this.padBye(conn, "owner-left");
    if (pm.t === "pad-hello") {
      const list = (await this.ctx.storage.get<string[]>(`padtokens:${owner}`)) ?? [];
      await this.ctx.storage.put({ [`pad:${token}`]: owner, [`padtokens:${owner}`]: [...list, token].slice(-8) });
    } else {
      // The same pad reconnecting: its old socket goes quietly.
      for (const other of this.getConnections<ConnState>()) {
        const os = stateOf(other);
        if (other.id !== conn.id && os?.pad && os.token === token) this.close(other, CLOSE.replaced, "replaced");
      }
    }
    conn.setState({ joined: false, at: now, pad: true, owner, token, last: now });
    this.sendJson(conn, { t: "pad-ok", token, name: person.name });
    this.games().padState(owner, true);
  }

  /** A pad's message: its owner's throws, aim and strokes. */
  private onPad(conn: Conn, st: PadConn, message: string, now: number) {
    if (now - st.last > 1000) conn.setState({ ...st, last: now });
    const pm = parsePadClientMessage(message);
    if (!pm || (pm.t !== "g-act" && pm.t !== "g-aim")) return;
    const owner = this.people().find((p) => p.id === st.owner);
    if (owner) this.games().onMessage(owner.id, owner.name, owner.s, pm, now);
  }

  private padSend(owner: string, msg: PadServerMessage) {
    for (const c of this.getConnections<ConnState>()) {
      const st = stateOf(c);
      if (st?.pad && !st.closed && st.owner === owner) this.sendJson(c, msg);
    }
  }

  /** A pad socket closed: its owner's page is told (once). */
  private padGone(conn: Conn) {
    const st = stateOf(conn);
    if (!st?.pad || st.closed) return;
    conn.setState({ ...st, closed: true });
    this.games().padState(st.owner, false);
  }

  /** The owner left the office: their pads are told and closed, their tokens forgotten. */
  private padsOwnerLeft(owner: string) {
    for (const c of this.getConnections<ConnState>()) {
      const st = stateOf(c);
      if (st?.pad && st.owner === owner) {
        c.setState({ ...st, closed: true });
        this.padBye(c, "owner-left");
      }
    }
    void (async () => {
      const list = (await this.ctx.storage.get<string[]>(`padtokens:${owner}`)) ?? [];
      await this.ctx.storage.delete([`padtokens:${owner}`, ...list.map((t) => `pad:${t}`)]);
    })();
  }

  // --- voice and boardroom (spec voice-and-boardroom) -------------------------------------------

  private onVoice(conn: Conn, st: Joined, msg: VoiceClientMessage) {
    if (msg.t === "lk-ticket") {
      this.send(conn, { t: "lk-ticket", ticket: this.tickets.issue(conn.id, Date.now()) });
    } else if (msg.t === "screen-claim") {
      // meeting-screens: a screen named, or someone present in the meeting, claims a hall screen.
      if (msg.screen !== undefined || this.meeting().claimsHere(st.id)) return this.meeting().claim(st.id, msg.screen, Date.now());
      // Granted only when free and the sender is on the boardroom's floor (the client checks the room).
      if (!this.screenHolder && inBoardroomSpace(st.s)) this.setScreen(st.id);
      else this.send(conn, { t: "screen", holder: this.screenHolder });
    } else if (msg.t === "screen-release") {
      if (this.meeting().release(st.id, msg.screen)) return; // meeting-screens
      if (msg.screen === undefined && this.screenHolder === st.id) this.setScreen(null);
    }
  }

  private setScreen(holder: string | null) {
    this.screenHolder = holder;
    void (holder ? this.ctx.storage.put("screen", holder) : this.ctx.storage.delete("screen"));
    this.sendAll({ t: "screen", holder });
  }

  /** RPC from `POST /livekit/token`: whose ticket this is, while they are still connected. */
  async redeemTicket(ticket: string): Promise<Redeemed | null> {
    const connId = this.tickets.redeem(ticket, Date.now());
    const conn = connId ? this.getConnection<ConnState>(connId) : undefined;
    const st = conn ? present(conn) : null;
    return st ? { id: st.id, name: st.name } : null;
  }

  private async ensureAlarm() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + ALARM_MS);
  }
}

/** On the boardroom's floor (the share lock's coarse check). */
const inBoardroomSpace = (s: PeerState | null): boolean =>
  s !== null && s.sp.k === "building" && s.sp.id === BOARDROOM_SPACE.id && s.sp.level === BOARDROOM_SPACE.level;
