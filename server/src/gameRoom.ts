// One match: a PartyServer Durable Object per match, started by the office (`/internal/start`).
// It runs any game from the kit registry by id and knows nothing about table tennis itself.
//
// - Join: `/parties/game/<name>?t=<token>`. A seat token makes a player, a phone token (from a
//   redeemed pairing code) that seat's phone, the spectate ticket a spectator. Anything else is
//   refused. A second socket for a seat replaces the first.
// - Loop: while both players are here and the match is live, a fixed 60 Hz step with each seat's
//   newest input. Players get `snap` every `60 / sendHz.players` ticks, spectators every
//   `60 / sendHz.spectators`. Events go out at once, except points, which wait the point grace so
//   a late but fair hit claim can still undo them (the pause after a point is longer than that).
// - Claims: `hit` is checked by the game's `checkClaim` against the state history; accepted ones
//   rewind and replay, refused ones get `hit-refused` (the hitter only).
// - Phones: a phone's input becomes that seat's paddle (the Mac's input is ignored meanwhile) and
//   is relayed at once to the seat's Mac, so it draws its own paddle one hop behind, not two.
// - End: when the game is over (or a player leaves, or is away FORFEIT_MS), `over` goes out, a
//   rematch is offered for REMATCH_MS, then the room reports to the office, closes every socket,
//   clears its storage and stops all timers. Nothing runs and nothing is sent when no match is live.

import { type Connection, type ConnectionContext, Server, getServerByName } from "partyserver";
import {
  FORFEIT_MS,
  GAME_BURST,
  GAME_CLOSE,
  GAME_RATE,
  type GameServerMessage,
  MATCH_TOKEN,
  type MatchOver,
  PAIR_CODE,
  PAIR_TTL_MS,
  parseGameClientMessage,
  POINT_GRACE_BASE_MS,
  POINT_GRACE_MAX_MS,
  REMATCH_MS,
  type Role,
} from "@polly/net";
import { type AnyGameDef, gameById, replay, StateHistory } from "@polly/games";
import { newToken } from "./table";

type Seat = 0 | 1;
type Setup = {
  game: string;
  office: string;
  seed: number;
  spectate: string;
  seats: [{ id: string; name: string; token: string }, { id: string; name: string; token: string }];
  /** Tests only (the start request is internal): game time runs this many times faster. */
  speed?: number;
};
type ConnState = { role: Role; seat: Seat | null; rtt: number };
type Conn = Connection<ConnState>;
type Bucket = { tokens: number; last: number };

const stateOf = (c: Conn): ConnState | null => c.state as ConnState | null;
const TICK_MS = 1000 / 60;
const MAX_CATCH_UP = 8;
/** After a forfeit there is no rematch: close soon after saying so. */
const FORFEIT_CLOSE_MS = 4000;

export class GameRoom extends Server<Env> {
  static options = { hibernate: true };

  private setup: Setup | null = null;
  private def: AnyGameDef | null = null;
  private history: StateHistory<unknown, unknown> | null = null;
  private s: unknown = null;
  private pending: [unknown, unknown] = [null, null];
  private phoneSeq: [number, number] = [-1, -1];
  private inputSeq: [number, number] = [-1, -1];
  private phoneTokens: [string | null, string | null] = [null, null];
  private pairCodes = new Map<string, { seat: Seat; expires: number }>();
  private heldPoints: { tick: number; at: number; e: unknown[] }[] = [];
  private score: [number, number] = [0, 0];
  private matchNo = 0;
  private loop: ReturnType<typeof setInterval> | null = null;
  private lastAt = 0;
  private acc = 0;
  private away: [number | null, number | null] = [null, null];
  private forfeitTimer: ReturnType<typeof setTimeout> | null = null;
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  private over: MatchOver | null = null;
  private votes: [boolean, boolean] = [false, false];
  private rematchUntil = 0;
  private buckets = new Map<string, Bucket>();
  private ended = false;

  async onStart() {
    this.setup = (await this.ctx.storage.get<Setup>("setup")) ?? null;
    if (this.setup) this.begin(this.setup.seed);
  }

  // --- Internal requests (from the office and the Worker; never routed from outside) -------------

  async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "POST") return new Response("Not found", { status: 404 });
    if (url.pathname.endsWith("/internal/start")) {
      if (this.setup) return new Response("Already started", { status: 409 });
      const setup = (await request.json()) as Setup;
      if (!gameById(setup.game)) return new Response("Unknown game", { status: 400 });
      await this.ctx.storage.put("setup", setup);
      this.setup = setup;
      this.ended = false;
      this.begin(setup.seed);
      // Nobody may ever come: end on its own if the players never connect.
      this.armForfeit();
      return Response.json({ ok: true });
    }
    if (url.pathname.endsWith("/internal/redeem")) {
      const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
      const code = typeof body?.code === "string" ? body.code : "";
      const entry = this.pairCodes.get(code);
      this.pairCodes.delete(code); // single use, whatever happens
      if (!this.setup || this.ended || !entry || entry.expires < Date.now() || !PAIR_CODE.test(code)) return new Response("Expired", { status: 404 });
      const token = newToken();
      this.phoneTokens[entry.seat] = token;
      return Response.json({ name: this.name, token, seat: entry.seat });
    }
    return new Response("Not found", { status: 404 });
  }

  // --- Sockets -------------------------------------------------------------------------------------

  async onConnect(conn: Conn, ctx: ConnectionContext) {
    const token = new URL(ctx.request.url).searchParams.get("t") ?? "";
    const setup = this.setup;
    if (!setup || this.ended || !MATCH_TOKEN.test(token)) return this.close(conn, GAME_CLOSE.badToken, "bad token");
    let role: Role;
    let seat: Seat | null = null;
    if (token === setup.seats[0].token || token === setup.seats[1].token) {
      role = "player";
      seat = token === setup.seats[0].token ? 0 : 1;
    } else if (token === this.phoneTokens[0] || token === this.phoneTokens[1]) {
      role = "phone";
      seat = token === this.phoneTokens[0] ? 0 : 1;
    } else if (token === setup.spectate) {
      role = "spectator";
    } else return this.close(conn, GAME_CLOSE.badToken, "bad token");

    // A second socket for the same seat and role replaces the first.
    if (seat !== null) {
      for (const other of this.conns()) {
        const os = stateOf(other);
        if (other.id !== conn.id && os?.role === role && os.seat === seat) {
          other.setState({ ...os, role: "spectator", seat: null });
          this.close(other, GAME_CLOSE.replaced, "replaced");
        }
      }
    }
    conn.setState({ role, seat, rtt: 0 });
    this.send(conn, this.welcome(role, seat));
    if (role === "phone") this.sendPlayers({ t: "phones", phones: this.phones() }, true);
    if (role === "player" && seat !== null) {
      if (this.away[seat] !== null || !this.loop) this.away[seat] = null;
      this.updatePresence();
    }
  }

  async onMessage(conn: Conn, message: string | ArrayBuffer | ArrayBufferView) {
    const st = stateOf(conn);
    if (!st || typeof message !== "string" || !this.take(conn.id)) return;
    const msg = parseGameClientMessage(message);
    const def = this.def;
    if (!msg || !def || !this.history) return;
    if (msg.t === "ping") {
      conn.setState({ ...st, rtt: msg.rtt });
      return this.send(conn, { t: "pong", c: msg.c, st: Date.now(), tick: this.history.latestTick });
    }
    if (st.seat === null || st.role === "spectator") return;
    const seat = st.seat;
    switch (msg.t) {
      case "input": {
        if (st.role !== "player" || this.phoneLive(seat) || msg.seq <= this.inputSeq[seat]) return;
        const pose = def.validInput(msg.pose);
        if (!pose) return;
        this.inputSeq[seat] = msg.seq;
        this.pending[seat] = pose;
        return;
      }
      case "pin": {
        if (st.role !== "phone" || msg.seq <= this.phoneSeq[seat] || !def.phoneInput) return;
        const pose = def.phoneInput(seat, { q: msg.q, rate: msg.rate });
        if (!pose) return;
        this.phoneSeq[seat] = msg.seq;
        this.pending[seat] = pose;
        const raw = JSON.stringify({ t: "paddle", seq: msg.seq, pose } satisfies GameServerMessage);
        for (const c of this.conns()) {
          const cs = stateOf(c);
          if (cs?.role === "player" && cs.seat === seat) this.sendRaw(c, raw);
        }
        return;
      }
      case "hit":
        if (st.role === "player") this.claim(conn, seat, msg.c);
        return;
      case "pair-req": {
        if (st.role !== "player" || this.ended) return;
        const code = `${this.name}-${newToken().toLowerCase().replace(/[^a-z0-9]/g, "").padEnd(10, "x").slice(0, 10)}`;
        for (const [k, v] of this.pairCodes) if (v.seat === seat || v.expires < Date.now()) this.pairCodes.delete(k);
        this.pairCodes.set(code, { seat, expires: Date.now() + PAIR_TTL_MS });
        return this.send(conn, { t: "pair", code, ttl: PAIR_TTL_MS });
      }
      case "leave":
        if (st.role === "player") this.finish({ winner: (1 - seat) as Seat, score: this.score, reason: "forfeit" });
        else this.close(conn, 1000, "phone left");
        return;
      case "rematch":
        if (st.role !== "player" || !this.over || this.over.reason !== "won" || Date.now() > this.rematchUntil) return;
        this.votes[seat] = true;
        if (this.votes[0] && this.votes[1]) this.restart();
        else this.sendAll({ t: "rematch", votes: this.votes, until: this.rematchUntil });
        return;
    }
  }

  onClose(conn: Conn) {
    this.buckets.delete(conn.id);
    this.left(conn);
  }

  onError(conn: Conn) {
    this.buckets.delete(conn.id);
    this.left(conn);
  }

  // --- The match -----------------------------------------------------------------------------------

  private begin(seed: number) {
    const setup = this.setup as Setup;
    const def = gameById(setup.game) as AnyGameDef;
    this.def = def;
    this.history = new StateHistory(def.historyTicks);
    this.s = def.init(seed);
    this.history.push(0, this.s);
    this.pending = [null, null];
    this.heldPoints = [];
    this.score = [0, 0];
    this.over = null;
    this.votes = [false, false];
  }

  private restart() {
    const setup = this.setup as Setup;
    this.matchNo++;
    this.clearEndTimer();
    this.begin((setup.seed + this.matchNo * 7919) | 0);
    const def = this.def as AnyGameDef;
    this.sendAll({ t: "restart", tick: 0, st: Date.now(), s: def.encode(this.s), score: this.score });
    this.updatePresence();
  }

  /** Runs or pauses the loop by who is here; starts the forfeit clock for an absent player. */
  private updatePresence() {
    if (this.ended) return;
    const here = this.playersHere();
    const now = Date.now();
    for (const seat of [0, 1] as const) {
      if (here[seat]) this.away[seat] = null;
      else this.away[seat] ??= now;
    }
    this.sendAll({ t: "away", away: [!here[0], !here[1]] });
    if (this.over) {
      if (!here[0] && !here[1]) this.shutdown();
      return;
    }
    if (here[0] && here[1]) {
      this.clearForfeit();
      this.startLoop();
    } else {
      this.stopLoop();
      this.armForfeit();
    }
  }

  private startLoop() {
    if (this.loop) return;
    this.lastAt = Date.now();
    this.acc = 0;
    this.loop = setInterval(() => this.tick(), TICK_MS);
  }

  private stopLoop() {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
  }

  private tick() {
    const def = this.def as AnyGameDef;
    const h = this.history as StateHistory<unknown, unknown>;
    const now = Date.now();
    this.acc += (now - this.lastAt) * Math.min(Math.max(this.setup?.speed ?? 1, 1), 20);
    this.lastAt = now;
    let n = 0;
    const cap = MAX_CATCH_UP * Math.min(Math.max(this.setup?.speed ?? 1, 1), 20);
    while (this.acc >= TICK_MS && n < cap && this.loop) {
      this.acc -= TICK_MS;
      n++;
      const inputs = this.pending;
      this.pending = [null, null];
      const t = h.latestTick;
      h.setInputs(t, inputs);
      const r = def.step(this.s, inputs);
      this.s = r.s;
      h.push(t + 1, r.s);
      this.emit(t + 1, r.events);
      const tick = t + 1;
      if (tick % Math.round(def.tickHz / def.sendHz.players) === 0) this.sendSnap("player", tick);
      if (tick % Math.round(def.tickHz / def.sendHz.spectators) === 0) this.sendSnap("spectator", tick);
      if (def.isOver(this.s)) {
        this.releasePoints(Infinity);
        const sum = def.summary(this.s);
        const winner = sum.winner === 0 || sum.winner === 1 ? sum.winner : null;
        this.finish({ winner, score: [sum.score[0] ?? 0, sum.score[1] ?? 0], reason: "won" });
        return;
      }
    }
    if (n === cap) this.acc = 0;
    this.releasePoints(now);
  }

  /** Sends a step's events: points (and the match's end) wait the grace, the rest go now. */
  private emit(tick: number, events: unknown[]) {
    if (events.length === 0) return;
    const held = events.filter(isPointish);
    const now = events.filter((e) => !isPointish(e));
    if (now.length) this.sendAll({ t: "ev", tick, e: now });
    if (held.length) this.heldPoints.push({ tick, at: Date.now() + this.grace(), e: held });
  }

  private releasePoints(now: number) {
    while (this.heldPoints.length && this.heldPoints[0].at <= now) {
      const p = this.heldPoints.shift() as { tick: number; e: unknown[] };
      for (const e of p.e) if ((e as { k: string }).k === "point") this.score = [...(e as { score: [number, number] }).score];
      this.sendAll({ t: "ev", tick: p.tick, e: p.e, score: this.score });
    }
  }

  /** 150 ms plus half the slowest player's ping, at most 250 ms. */
  private grace(): number {
    let rtt = 0;
    for (const c of this.conns()) {
      const st = stateOf(c);
      if (st?.role === "player") rtt = Math.max(rtt, st.rtt);
    }
    return Math.min(POINT_GRACE_MAX_MS, POINT_GRACE_BASE_MS + rtt / 2);
  }

  private claim(conn: Conn, seat: Seat, raw: unknown) {
    const def = this.def as AnyGameDef;
    const h = this.history as StateHistory<unknown, unknown>;
    const c = def.validClaim(raw) as { tick: number } | null;
    if (!c) return this.send(conn, { t: "hit-refused", tick: -1, why: "bad claim" });
    if (!this.loop) return this.send(conn, { t: "hit-refused", tick: c.tick, why: "not playing" });
    const phone = this.phoneConn(seat);
    const slackMs = phone ? (stateOf(phone)?.rtt ?? 0) / 2 : 0;
    const r = def.checkClaim(h, seat, c, { slackMs });
    if (!r.ok) return this.send(conn, { t: "hit-refused", tick: c.tick, why: r.why });
    // Points decided after the hit on the old path never happened.
    this.heldPoints = this.heldPoints.filter((p) => p.tick < r.tick);
    const re = replay(def, h, r.tick, r.s);
    this.s = re.s;
    this.sendAll({ t: "ev", tick: r.tick, e: r.events.filter((e) => !isPointish(e)) });
    const later = [...r.events, ...re.events].filter(isPointish);
    if (later.length) this.heldPoints.push({ tick: h.latestTick, at: Date.now() + this.grace(), e: later });
    this.sendSnap("player", h.latestTick);
  }

  /** The match is decided (or abandoned): say so, offer a rematch when it was won, then shut down. */
  private finish(over: MatchOver) {
    if (this.over || this.ended) return;
    this.stopLoop();
    this.clearForfeit();
    this.over = over;
    this.score = over.score;
    this.votes = [false, false];
    this.rematchUntil = Date.now() + REMATCH_MS;
    this.sendAll({ t: "over", ...over });
    this.clearEndTimer();
    this.endTimer = setTimeout(() => this.shutdown(), over.reason === "won" ? REMATCH_MS : FORFEIT_CLOSE_MS);
    if (over.reason === "won") this.sendAll({ t: "rematch", votes: this.votes, until: this.rematchUntil });
  }

  private armForfeit() {
    if (this.forfeitTimer || this.ended) return;
    this.forfeitTimer = setTimeout(() => {
      this.forfeitTimer = null;
      const here = this.playersHere();
      if (here[0] && here[1]) return;
      if (!here[0] && !here[1]) this.finish({ winner: null, score: this.score, reason: "abandoned" });
      else this.finish({ winner: here[0] ? 0 : 1, score: this.score, reason: "forfeit" });
    }, FORFEIT_MS);
  }

  private clearForfeit() {
    if (this.forfeitTimer) clearTimeout(this.forfeitTimer);
    this.forfeitTimer = null;
  }

  private clearEndTimer() {
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;
  }

  /** Reports to the office, closes everything, forgets the match and stops every timer. */
  private async shutdown() {
    if (this.ended) return;
    this.ended = true;
    this.stopLoop();
    this.clearForfeit();
    this.clearEndTimer();
    const setup = this.setup;
    this.sendAll({ t: "closed", why: "ended" });
    for (const c of this.conns()) this.close(c, GAME_CLOSE.ended, "ended");
    this.pairCodes.clear();
    this.phoneTokens = [null, null];
    this.setup = null;
    this.def = null;
    this.history = null;
    this.s = null;
    await this.ctx.storage.deleteAll();
    if (setup) {
      try {
        const office = await getServerByName(this.env.Office, setup.office);
        await office.fetch(new Request(`https://office.internal/parties/office/${setup.office}/internal/ended`, { method: "POST", body: JSON.stringify({ name: this.name }) }));
      } catch (err) {
        console.log(`[game] could not report the end: ${String(err)}`);
      }
    }
  }

  private left(conn: Conn) {
    const st = stateOf(conn);
    if (!st || this.ended) return;
    if (st.role === "phone") this.sendPlayers({ t: "phones", phones: this.phones(conn.id) }, true);
    if (st.role === "player") queueMicrotask(() => this.updatePresence());
    // Nobody left at all: stop now.
    if (this.conns().every((c) => c.id === conn.id)) queueMicrotask(() => this.shutdown());
  }

  // --- Helpers -------------------------------------------------------------------------------------

  private welcome(role: Role, seat: Seat | null): GameServerMessage {
    const setup = this.setup as Setup;
    const def = this.def as AnyGameDef;
    const h = this.history as StateHistory<unknown, unknown>;
    return {
      t: "welcome",
      game: setup.game,
      role,
      seat,
      names: [setup.seats[0].name, setup.seats[1].name],
      tick: h.latestTick,
      st: Date.now(),
      s: def.encode(this.s),
      score: this.score,
      phones: this.phones(),
      away: this.playersHere().map((h) => !h) as [boolean, boolean],
    };
  }

  private sendSnap(to: "player" | "spectator", tick: number) {
    const def = this.def as AnyGameDef;
    const raw = JSON.stringify({ t: "snap", tick, st: Date.now(), s: def.encode(this.s) } satisfies GameServerMessage);
    for (const c of this.conns()) if (stateOf(c)?.role === to) this.sendRaw(c, raw);
  }

  private conns(): Conn[] {
    return [...this.getConnections<ConnState>()];
  }

  private playersHere(): [boolean, boolean] {
    const here: [boolean, boolean] = [false, false];
    for (const c of this.conns()) {
      const st = stateOf(c);
      if (st?.role === "player" && st.seat !== null && c.readyState === WebSocket.OPEN) here[st.seat] = true;
    }
    return here;
  }

  private phoneConn(seat: Seat, except?: string): Conn | null {
    return this.conns().find((c) => c.id !== except && stateOf(c)?.role === "phone" && stateOf(c)?.seat === seat) ?? null;
  }

  private phoneLive(seat: Seat): boolean {
    return this.phoneConn(seat) !== null;
  }

  private phones(except?: string): [boolean, boolean] {
    return [this.phoneConn(0, except) !== null, this.phoneConn(1, except) !== null];
  }

  /** 40 messages a second per socket, bursts to 50; over that they are dropped. */
  private take(id: string): boolean {
    const now = Date.now();
    const b = this.buckets.get(id) ?? { tokens: GAME_BURST, last: now };
    b.tokens = Math.min(GAME_BURST, b.tokens + ((now - b.last) / 1000) * GAME_RATE);
    b.last = now;
    this.buckets.set(id, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  private send(conn: Conn, msg: GameServerMessage) {
    this.sendRaw(conn, JSON.stringify(msg));
  }

  private sendRaw(conn: Conn, raw: string) {
    try {
      conn.send(raw);
    } catch {
      // Closing; its close handler cleans up.
    }
  }

  private sendAll(msg: GameServerMessage) {
    const raw = JSON.stringify(msg);
    for (const c of this.conns()) this.sendRaw(c, raw);
  }

  /** To the players, and with `phones` their phones too. */
  private sendPlayers(msg: GameServerMessage, phones = false) {
    const raw = JSON.stringify(msg);
    for (const c of this.conns()) {
      const role = stateOf(c)?.role;
      if (role === "player" || (phones && role === "phone")) this.sendRaw(c, raw);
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

const isPointish = (e: unknown): boolean => {
  const k = (e as { k?: unknown } | null)?.k;
  return k === "point" || k === "over";
};
