// The Game Room's game host (spec game-room-server), kept by the office room like the meeting.
//
// - Five stations (two chess tables, darts, bowling, draw & guess), each idle, lobby, playing or
//   over, with seats and a game state from the shared rules (`@polly/games`). Everyone else
//   watches. `g-join` puts you in a lobby (on HQ level 26 only); anyone in it can start: darts and
//   bowling alone or with others, chess with two (a person and an agent, or two people). Draw & guess joins by place: two seconds in the drawing corner, out when you walk out.
// - Every action goes through the game's own `apply`; a wrong move or one out of turn is dropped.
//   Secrets (the draw word and choices) stay here: views are made per person for draw & guess.
// - Leaving: a lobby member off the floor for 10 s leaves the lobby; `g-leave` or leaving the
//   office leaves a game. In a two-player game the other wins after a short "<name> left" notice,
//   then the station goes back to idle; in a group game the rest play on, and one left ends it.
// - Timers: one `setTimeout` for the earliest deadline over every station (draw phases, chess
//   clocks, notices, the corner dwell, the off-floor wait), cleared when there is none, so a room
//   with no live game hibernates.
// - Storage: `game:<station>` after each change (not stroke batches; strokes stay in memory for
//   late joiners), `games:board` the day's results (UTC), `padcode:<secret>` each pad code until
//   used or stale.
// - Phone pads: `g-pad-code` gives a single-use secret valid for 2 minutes. The room redeems it
//   (`redeemPad`), keeps the pad socket, and tells the host when a pad comes and goes.

import {
  AIM_EVERY_MS,
  type GameBoard,
  type GameClientMessage,
  type GameEvent,
  type GameServerMessage,
  kindOf,
  MAX_SEATS,
  PAD_CODE_MS,
  type PadServerMessage,
  type PeerState,
  type Seat,
  type Station,
  STATIONS,
  type StationOpts,
  type StationView,
  type Stroke,
} from "@polly/net";
import { bowling, chess, corner, darts, draw, seatOwner } from "@polly/games";

type Phase = StationView["phase"];
type AnyState = chess.State | darts.State | bowling.State | draw.State;

/** One station as stored. */
export type Live = {
  phase: Phase;
  seats: Seat[];
  opts: StationOpts;
  state: AnyState | null;
  notice: string | null;
  noticeUntil: number | null;
  /** Back to idle when the notice clears (a game ended by a leave). */
  idleAfter: boolean;
};

type StoredBoard = { day: string; bests: GameBoard["bests"]; chessCounts: Record<string, number> };

export type GameHooks = {
  storage: DurableObjectStorage;
  /** People in the office now: id, name and last state. */
  people(): { id: string; name: string; s: PeerState | null }[];
  sendTo(id: string, msg: GameServerMessage): void;
  broadcast(msg: GameServerMessage): void;
  /** To the owner's connected phone pads. */
  padSend(owner: string, msg: PadServerMessage): void;
  /** The office's invite code (the pad code's first part). */
  code(): string;
};

export const NOTICE_MS = 4000;
export const CORNER_DWELL_MS = 2000;
export const OFF_FLOOR_MS = 10_000;
export const PAD_CODE_EVERY_MS = 3000;
const STROKES_KEEP = 4000;

const KEY = (st: Station) => `game:${st}`;
const BOARD_KEY = "games:board";
const PAD_KEY = "padcode:";

const randomHex = (bytes: number): string => {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
};
const newSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0];
export const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);
const blank = (): Live => ({ phase: "idle", seats: [], opts: {}, state: null, notice: null, noticeUntil: null, idleAfter: false });
const emptyBoard = (day: string): StoredBoard => ({ day, bests: { chessWins: null, bowlingHigh: null, dartsCheckout: null, drawTop: null }, chessCounts: {} });
const isStrokeAction = (a: { k: string }) => a.k === "strokes" || a.k === "clear" || a.k === "undo";

export class OfficeGames {
  private stations = new Map<Station, Live>(STATIONS.map((st) => [st, blank()]));
  private board: StoredBoard = emptyBoard("1970-01-01");
  private lastBoard = "";
  /** The drawing so far this round (memory only). */
  private strokes: Stroke[] = [];
  private cornerSince = new Map<string, number>();
  private offFloorSince = new Map<string, number>();
  /** Connected pad sockets per owner. */
  private pads = new Map<string, number>();
  private lastPadView = new Map<string, string>();
  private lastAim = new Map<string, number>();
  private lastPadCode = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private timerAt: number | null = null;

  constructor(private readonly hooks: GameHooks) {}

  /** For tests: a station as stored, and when the one timer fires (null: none). */
  station(st: Station): Live {
    return this.stations.get(st)!;
  }
  get nextTimer(): number | null {
    return this.timerAt;
  }

  async load(now: number) {
    const got = await this.hooks.storage.get<Live>(STATIONS.map(KEY));
    for (const st of STATIONS) {
      const live = got.get(KEY(st));
      if (live) this.stations.set(st, { ...blank(), ...live });
    }
    const b = await this.hooks.storage.get<StoredBoard>(BOARD_KEY);
    this.board = b && b.day === dayOf(now) ? b : emptyBoard(dayOf(now));
    this.lastBoard = JSON.stringify(this.boardMsg());
    this.tick(now);
  }

  // --- views ------------------------------------------------------------------------------------

  private gameView(st: Station, s: AnyState, forId: string | null) {
    switch (kindOf(st)) {
      case "chess":
        return chess.view(s as chess.State);
      case "darts":
        return darts.view(s as darts.State);
      case "bowling":
        return bowling.view(s as bowling.State);
      case "draw":
        return draw.view(s as draw.State, forId);
    }
  }

  view(st: Station, forId: string | null): StationView {
    const l = this.stations.get(st)!;
    const pads = [...new Set(l.seats.map(seatOwner))].filter((id) => (this.pads.get(id) ?? 0) > 0);
    return { st, phase: l.phase, seats: l.seats, game: l.state ? this.gameView(st, l.state, forId) : null, notice: l.notice, pads, opts: l.opts };
  }

  private sendView(st: Station) {
    if (kindOf(st) === "draw") for (const p of this.hooks.people()) this.hooks.sendTo(p.id, { t: "g-view", v: this.view(st, p.id) });
    else this.hooks.broadcast({ t: "g-view", v: this.view(st, null) });
  }

  /** A person joined the office: every station, the board, and the drawing so far. */
  welcome(id: string) {
    for (const st of STATIONS) this.hooks.sendTo(id, { t: "g-view", v: this.view(st, id) });
    this.hooks.sendTo(id, { t: "g-board", b: this.boardMsg() });
    const d = this.stations.get("draw")!;
    if (d.phase === "playing" && this.strokes.length) this.hooks.sendTo(id, { t: "g-strokes-all", strokes: this.strokes });
    this.padRefresh();
  }

  // --- messages ---------------------------------------------------------------------------------

  onMessage(id: string, name: string, s: PeerState | null, msg: GameClientMessage, now: number) {
    switch (msg.t) {
      case "g-join":
        return this.join(msg.st, id, name, s, msg.seat, now);
      case "g-leave":
        return this.leave(msg.st, id, now);
      case "g-start":
        return this.start(msg.st, id, msg.opts ?? {}, now);
      case "g-agent":
        return this.seatAgent(msg, id, now);
      case "g-act":
        return this.act(msg.st, id, msg.a, msg.asAgent === true, now);
      case "g-aim":
        return this.aim(msg.st, id, msg.v, now);
      case "g-pad-code":
        return void this.padCode(id, now);
    }
  }

  private save(st: Station) {
    void this.hooks.storage.put(KEY(st), this.stations.get(st)!);
  }

  /** After any change to a station: store it, tell everyone, update pads, the board and the timer. */
  private changed(st: Station, now: number, store = true) {
    if (store) this.save(st);
    this.sendView(st);
    this.padRefresh();
    this.boardRefresh();
    this.schedule(now);
  }

  private seatedAnywhere(id: string, phases: Phase[]): Station | null {
    for (const st of STATIONS) {
      const l = this.stations.get(st)!;
      if (phases.includes(l.phase) && l.seats.some((x) => seatOwner(x) === id)) return st;
    }
    return null;
  }

  private join(st: Station, id: string, name: string, s: PeerState | null, seat: 0 | 1 | undefined, now: number) {
    const kind = kindOf(st);
    if (kind === "draw" || !corner.onGameRoomFloor(s)) return;
    const l = this.stations.get(st)!;
    if (l.phase === "playing" || this.seatedAnywhere(id, ["playing"])) return;
    if (l.seats.some((x) => seatOwner(x) === id) && l.phase === "lobby") return;
    // One lobby at a time.
    for (const other of STATIONS) if (other !== st) this.dropFromLobby(other, id, now);
    let next: Live = l.phase === "lobby" ? l : { ...blank(), phase: "lobby" };
    if (next.seats.length >= MAX_SEATS[kind]) return;
    const me: Seat = { kind: "person", id, name };
    next = { ...next, phase: "lobby", seats: kind === "chess" && seat === 0 ? [me, ...next.seats] : [...next.seats, me] };
    this.stations.set(st, next);
    this.changed(st, now);
  }

  private dropFromLobby(st: Station, id: string, now: number) {
    const l = this.stations.get(st)!;
    if (l.phase !== "lobby" || !l.seats.some((x) => seatOwner(x) === id)) return;
    const seats = l.seats.filter((x) => seatOwner(x) !== id);
    this.stations.set(st, seats.length ? { ...l, seats } : blank());
    this.changed(st, now);
  }

  private leave(st: Station, id: string, now: number) {
    const l = this.stations.get(st)!;
    if (l.phase === "lobby") return this.dropFromLobby(st, id, now);
    if (l.phase === "playing" && l.seats.some((x) => seatOwner(x) === id)) this.leaveGame(st, id, now);
  }

  /** Someone leaves a running game. */
  private leaveGame(st: Station, id: string, now: number) {
    const l = this.stations.get(st)!;
    if (l.phase !== "playing" || !l.state) return;
    const who = l.seats.find((x) => x.kind === "person" && x.id === id)?.name ?? l.seats.find((x) => seatOwner(x) === id)?.name ?? "Someone";
    const notice = `${who} left`;
    const kind = kindOf(st);
    if (kind === "chess") {
      const mine = l.seats.map((x, i) => (seatOwner(x) === id ? i : -1)).filter((i) => i >= 0);
      // Leaving a game against your own agent ends it with no winner.
      const loser: chess.Side | null = mine.length === 1 ? (mine[0] === 0 ? "w" : "b") : null;
      const r = chess.end(l.state as chess.State, loser, "left", now);
      this.stations.set(st, { ...l, state: r.s, phase: "over", notice, noticeUntil: now + NOTICE_MS, idleAfter: true });
      this.emit(st, r.events);
      this.finish(st);
      return this.changed(st, now);
    }
    if (kind === "draw") {
      const r = draw.removePlayer(l.state as draw.State, id, now);
      const seats = l.seats.filter((x) => seatOwner(x) !== id);
      this.stations.set(st, { ...l, seats, state: r.s, notice, noticeUntil: now + NOTICE_MS });
      this.emit(st, r.events);
      if (r.s.phase === "over") this.over(st);
      return this.changed(st, now);
    }
    const seat = l.seats.findIndex((x) => seatOwner(x) === id);
    if (seat < 0) return;
    const seats = l.seats.filter((_, i) => i !== seat);
    const r = kind === "darts" ? darts.drop(l.state as darts.State, seat) : bowling.drop(l.state as bowling.State, seat);
    const ended = kind === "darts" ? (r.s as darts.State).winner !== null || seats.length < 1 : (r.s as bowling.State).done;
    this.stations.set(st, { ...l, seats, state: r.s, notice, noticeUntil: now + NOTICE_MS, phase: ended ? "over" : "playing", idleAfter: ended });
    this.emit(st, r.events as GameEvent[]);
    if (ended) this.finish(st);
    this.changed(st, now);
  }

  private start(st: Station, id: string, opts: StationOpts, now: number) {
    const l = this.stations.get(st)!;
    const kind = kindOf(st);
    let seats = l.seats;
    if (kind === "draw") {
      if (l.phase !== "lobby" && l.phase !== "over") return;
      const here = this.cornerPeople(now);
      if (!here.some((p) => p.id === id) || here.length < 2) return;
      seats = here;
      this.strokes = [];
    } else {
      if (l.phase !== "lobby" || !l.seats.some((x) => seatOwner(x) === id)) return;
      if (kind === "chess" ? seats.length !== 2 : seats.length < 1) return;
    }
    const o: StationOpts = kind === "chess" ? { clock: opts.clock === true } : kind === "bowling" ? { frames: opts.frames === 5 ? 5 : 10 } : {};
    const seed = newSeed();
    const state: AnyState =
      kind === "chess" ? chess.init(seats, o, seed, now) : kind === "darts" ? darts.init(seats, o, seed) : kind === "bowling" ? bowling.init(seats, o, seed) : draw.init(seats, o, seed, now);
    this.stations.set(st, { ...blank(), phase: "playing", seats, opts: o, state });
    this.changed(st, now);
  }

  private seatAgent(msg: Extract<GameClientMessage, { t: "g-agent" }>, id: string, now: number) {
    const l = this.stations.get(msg.st)!;
    if (l.phase !== "lobby" || l.seats.length !== 1) return;
    const me = l.seats[0];
    if (me.kind !== "person" || me.id !== id) return;
    const agent: Seat = { kind: "agent", owner: id, agentId: msg.agentId, name: msg.name, look: msg.look };
    this.stations.set(msg.st, { ...l, seats: [me, agent] });
    this.changed(msg.st, now);
  }

  private act(st: Station, id: string, a: unknown, asAgent: boolean, now: number) {
    const l = this.stations.get(st)!;
    if (l.phase !== "playing" || !l.state) return;
    const kind = kindOf(st);
    let r: { s: AnyState; events: GameEvent[] } | null = null;
    let quiet = false;
    if (kind === "draw") {
      const act = a as draw.Action;
      r = draw.apply(l.state as draw.State, id, act, now) as typeof r;
      quiet = isStrokeAction(act);
    } else {
      const seat = asAgent ? l.seats.findIndex((x) => x.kind === "agent" && x.owner === id) : l.seats.findIndex((x) => x.kind === "person" && x.id === id);
      if (seat < 0) return;
      if (kind === "chess") {
        let act = a as chess.Action;
        // Only an agent seat is ever away or moves by the fallback.
        if (!asAgent && act.k === "away") return;
        if (!asAgent && act.k === "move" && (act.fallback || act.remark)) act = { k: "move", uci: act.uci };
        r = chess.apply(l.state as chess.State, seat, act, now);
      } else if (kind === "darts") r = darts.apply(l.state as darts.State, seat, a as darts.Action);
      else r = bowling.apply(l.state as bowling.State, seat, a as bowling.Action);
    }
    if (!r) return;
    this.stations.set(st, { ...l, state: r.s });
    this.emit(st, r.events);
    if (this.isOver(st)) this.over(st);
    // Stroke batches change nothing in the view and are not stored.
    if (quiet) return this.padRefresh();
    this.changed(st, now);
  }

  private aim(st: Station, id: string, v: [number, number], now: number) {
    const l = this.stations.get(st)!;
    if (l.phase !== "playing" || !l.seats.some((x) => x.kind === "person" && x.id === id)) return;
    const key = `${st}:${id}`;
    if (now - (this.lastAim.get(key) ?? 0) < AIM_EVERY_MS - 10) return;
    this.lastAim.set(key, now);
    this.hooks.broadcast({ t: "g-aim", st, who: id, v });
  }

  /** Sends a game's events: draw & guess events with `to` go only to those people. */
  private emit(st: Station, events: (GameEvent | draw.Event)[]) {
    for (const ev of events) {
      if (st === "draw") {
        if (ev.k === "strokes") {
          this.strokes.push(...(ev as { s: Stroke[] }).s);
          if (this.strokes.length > STROKES_KEEP) this.strokes.splice(0, this.strokes.length - STROKES_KEEP);
        } else if (ev.k === "clear") this.strokes = [];
        else if (ev.k === "undo") this.strokes = draw.undoStrokes(this.strokes);
      }
      const to = (ev as draw.Event).to;
      if (to) {
        const { to: _drop, ...rest } = ev as draw.Event;
        for (const p of new Set(to)) this.hooks.sendTo(p, { t: "g-event", st, ev: rest });
      } else this.hooks.broadcast({ t: "g-event", st, ev: ev as GameEvent });
    }
  }

  private isOver(st: Station): boolean {
    const l = this.stations.get(st)!;
    if (!l.state) return false;
    switch (kindOf(st)) {
      case "chess":
        return (l.state as chess.State).result !== null;
      case "darts":
        return (l.state as darts.State).winner !== null;
      case "bowling":
        return (l.state as bowling.State).done;
      case "draw":
        return (l.state as draw.State).phase === "over";
    }
  }

  /** A game reached its end on its own. */
  private over(st: Station) {
    const l = this.stations.get(st)!;
    if (l.phase !== "playing") return;
    this.stations.set(st, { ...l, phase: "over" });
    this.finish(st);
  }

  // --- the day's board ----------------------------------------------------------------------------

  private finish(st: Station) {
    const l = this.stations.get(st)!;
    const b = this.board;
    const better = (cur: { n: number } | null, n: number) => !cur || n > cur.n;
    switch (kindOf(st)) {
      case "chess": {
        const s = l.state as chess.State;
        if (!s.result?.winner) break;
        const name = l.seats[s.result.winner === "w" ? 0 : 1]?.name;
        if (!name) break;
        const n = (b.chessCounts[name] ?? 0) + 1;
        b.chessCounts[name] = n;
        if (better(b.bests.chessWins, n) || b.bests.chessWins?.name === name) b.bests.chessWins = { name, n };
        break;
      }
      case "darts": {
        const s = l.state as darts.State;
        const name = s.winner !== null ? l.seats[s.winner]?.name : null;
        if (name && s.best !== null && better(b.bests.dartsCheckout, s.best)) b.bests.dartsCheckout = { name, n: s.best };
        break;
      }
      case "bowling": {
        const s = l.state as bowling.State;
        bowling.totals(s).forEach((n, i) => {
          const name = l.seats[i]?.name;
          if (name && n > 0 && better(b.bests.bowlingHigh, n)) b.bests.bowlingHigh = { name, n };
        });
        break;
      }
      case "draw": {
        const s = l.state as draw.State;
        const top = draw.leader(s);
        const name = top ? s.names[top.id] : null;
        if (top && name && top.n > 0 && better(b.bests.drawTop, top.n)) b.bests.drawTop = { name, n: top.n };
        break;
      }
    }
    void this.hooks.storage.put(BOARD_KEY, b);
  }

  private nowLine(st: Station): string | null {
    const l = this.stations.get(st)!;
    if (l.phase !== "playing") return null;
    if (kindOf(st) === "chess") return `Chess: ${l.seats[0]?.name ?? "?"} vs ${l.seats[1]?.name ?? "?"}`;
    const n = kindOf(st) === "draw" ? (l.state as draw.State).players.length : l.seats.length;
    return `${st === "darts" ? "Darts" : st === "bowling" ? "Bowling" : "Draw & guess"}: ${n} playing`;
  }

  boardMsg(): GameBoard {
    const now = STATIONS.map((st) => ({ st, line: this.nowLine(st) })).filter((x): x is { st: Station; line: string } => x.line !== null);
    return { day: this.board.day, now, bests: this.board.bests };
  }

  private boardRefresh() {
    const day = dayOf(Date.now());
    if (day !== this.board.day) {
      this.board = emptyBoard(day);
      void this.hooks.storage.put(BOARD_KEY, this.board);
    }
    const b = this.boardMsg();
    const raw = JSON.stringify(b);
    if (raw === this.lastBoard) return;
    this.lastBoard = raw;
    this.hooks.broadcast({ t: "g-board", b });
  }

  // --- presence: the drawing corner and the floor -------------------------------------------------

  /** People who have been in the drawing corner for the dwell time, in the order they came. */
  private cornerPeople(now: number): Extract<Seat, { kind: "person" }>[] {
    const names = new Map(this.hooks.people().map((p) => [p.id, p.name]));
    return [...this.cornerSince]
      .filter(([id, since]) => now - since >= CORNER_DWELL_MS && names.has(id))
      .sort((a, b) => a[1] - b[1])
      .map(([id]) => ({ kind: "person" as const, id, name: names.get(id)! }));
  }

  /** Someone moved: corner membership and the off-floor wait. */
  moved(now: number) {
    this.refreshFloor(now);
    this.schedule(now);
  }

  private refreshFloor(now: number) {
    const people = this.hooks.people();
    const byId = new Map(people.map((p) => [p.id, p]));
    // The drawing corner.
    for (const p of people) {
      if (corner.inDrawCorner(p.s)) {
        if (!this.cornerSince.has(p.id)) this.cornerSince.set(p.id, now);
      } else this.cornerSince.delete(p.id);
    }
    for (const id of [...this.cornerSince.keys()]) if (!byId.has(id)) this.cornerSince.delete(id);
    const here = this.cornerPeople(now);
    const d = this.stations.get("draw")!;
    if (d.phase === "over" && !here.length && d.noticeUntil === null) {
      this.stations.set("draw", blank());
      this.changed("draw", now);
    } else if (d.phase === "idle" || d.phase === "lobby") {
      const before = JSON.stringify(d.seats);
      if (JSON.stringify(here) !== before) {
        this.stations.set("draw", here.length ? { ...blank(), phase: "lobby", seats: here } : blank());
        this.changed("draw", now);
      }
    } else if (d.phase === "playing" && d.state) {
      let s = d.state as draw.State;
      let seats = d.seats;
      let touched = false;
      for (const p of here) {
        if (!seats.some((x) => seatOwner(x) === p.id)) {
          s = draw.addPlayer(s, p.id, p.name);
          seats = [...seats, p];
          touched = true;
        }
      }
      if (touched) {
        this.stations.set("draw", { ...d, state: s, seats });
        this.changed("draw", now);
      }
      for (const x of seats) if (!this.cornerSince.has(seatOwner(x))) this.leaveGame("draw", seatOwner(x), now);
    }
    // Lobby members off the floor for too long leave the lobby.
    const inLobby = new Set<string>();
    for (const st of STATIONS) {
      const l = this.stations.get(st)!;
      if (st !== "draw" && l.phase === "lobby") for (const x of l.seats) inLobby.add(seatOwner(x));
    }
    for (const id of [...this.offFloorSince.keys()]) if (!inLobby.has(id)) this.offFloorSince.delete(id);
    for (const st of STATIONS) {
      const l = this.stations.get(st)!;
      if (st === "draw" || l.phase !== "lobby") continue;
      for (const x of l.seats) {
        const id = seatOwner(x);
        const on = corner.onGameRoomFloor(byId.get(id)?.s ?? null);
        if (on) this.offFloorSince.delete(id);
        else {
          const since = this.offFloorSince.get(id) ?? now;
          this.offFloorSince.set(id, since);
          if (now - since >= OFF_FLOOR_MS) {
            this.offFloorSince.delete(id);
            this.dropFromLobby(st, id, now);
          }
        }
      }
    }
  }

  /** A person left the office: their lobbies, games and agent seats. */
  gone(id: string, now: number) {
    this.cornerSince.delete(id);
    this.offFloorSince.delete(id);
    this.pads.delete(id);
    this.lastPadView.delete(id);
    for (const st of STATIONS) {
      const l = this.stations.get(st)!;
      if (!l.seats.some((x) => seatOwner(x) === id)) continue;
      if (l.phase === "lobby") this.dropFromLobby(st, id, now);
      else if (l.phase === "playing") this.leaveGame(st, id, now);
    }
    this.schedule(now);
  }

  // --- timers -------------------------------------------------------------------------------------

  private deadlines(now: number): number[] {
    const out: number[] = [];
    for (const st of STATIONS) {
      const l = this.stations.get(st)!;
      if (l.noticeUntil !== null) out.push(l.noticeUntil);
      if (l.phase !== "playing" || !l.state) continue;
      const k = kindOf(st);
      const at = k === "chess" ? chess.nextDeadline(l.state as chess.State) : k === "draw" ? draw.nextDeadline(l.state as draw.State) : null;
      if (at !== null) out.push(at);
    }
    const d = this.stations.get("draw")!;
    for (const [id, since] of this.cornerSince) {
      const due = since + CORNER_DWELL_MS;
      if (due > now && !d.seats.some((x) => seatOwner(x) === id)) out.push(due);
    }
    for (const since of this.offFloorSince.values()) out.push(Math.max(now + 1, since + OFF_FLOOR_MS));
    return out;
  }

  private schedule(now: number) {
    const all = this.deadlines(now);
    if (!all.length) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.timerAt = null;
      return;
    }
    const at = Math.min(...all);
    if (this.timer && this.timerAt === at) return;
    if (this.timer) clearTimeout(this.timer);
    this.timerAt = at;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.timerAt = null;
      this.tick(Date.now());
    }, Math.max(0, at - now));
  }

  /** Runs whatever is due: game deadlines, notices, the corner dwell and the off-floor wait. */
  tick(now: number) {
    for (const st of STATIONS) {
      let l = this.stations.get(st)!;
      let touched = false;
      for (let guard = 0; guard < 8 && l.phase === "playing" && l.state; guard++) {
        const k = kindOf(st);
        const r = k === "chess" ? chess.tick(l.state as chess.State, now) : k === "draw" ? draw.tick(l.state as draw.State, now) : null;
        if (!r) break;
        this.stations.set(st, { ...l, state: r.s });
        this.emit(st, r.events as GameEvent[]);
        if (this.isOver(st)) this.over(st);
        l = this.stations.get(st)!;
        touched = true;
      }
      if (l.noticeUntil !== null && now >= l.noticeUntil) {
        this.stations.set(st, l.idleAfter ? blank() : { ...l, notice: null, noticeUntil: null });
        touched = true;
      }
      if (touched) {
        this.save(st);
        this.sendView(st);
      }
    }
    this.refreshFloor(now);
    this.padRefresh();
    this.boardRefresh();
    this.schedule(now);
  }

  // --- phone pads ---------------------------------------------------------------------------------

  private async padCode(id: string, now: number) {
    if (now - (this.lastPadCode.get(id) ?? 0) < PAD_CODE_EVERY_MS) return;
    this.lastPadCode.set(id, now);
    const secret = randomHex(16);
    const exp = now + PAD_CODE_MS;
    await this.hooks.storage.put(PAD_KEY + secret, { owner: id, exp, used: false });
    this.hooks.sendTo(id, { t: "g-pad-code", code: `${this.hooks.code()}.${secret}`, exp });
  }

  /** The owner of a pad code, once; "used" for a second try, "expired" when stale or unknown. */
  async redeemPad(secret: string, now: number): Promise<{ owner: string } | "expired" | "used"> {
    const key = PAD_KEY + secret;
    const c = await this.hooks.storage.get<{ owner: string; exp: number; used: boolean }>(key);
    if (!c) return "expired";
    if (now > c.exp) {
      await this.hooks.storage.delete(key);
      return "expired";
    }
    if (c.used) return "used";
    await this.hooks.storage.put(key, { ...c, used: true });
    return { owner: c.owner };
  }

  /** A pad socket for `owner` came or went. */
  padState(owner: string, connected: boolean) {
    const n = Math.max(0, (this.pads.get(owner) ?? 0) + (connected ? 1 : -1));
    if (n) this.pads.set(owner, n);
    else this.pads.delete(owner);
    this.lastPadView.delete(owner);
    for (const st of STATIONS) if (this.stations.get(st)!.seats.some((x) => seatOwner(x) === owner)) this.sendView(st);
    if (n) this.padRefresh();
  }

  /** What the owner's pad shows now. */
  padView(owner: string): Extract<PadServerMessage, { t: "pad-view" }> {
    const people = this.hooks.people();
    const ownerHere = people.some((p) => p.id === owner);
    const order: Phase[] = ["playing", "lobby", "over"];
    let st: Station | null = null;
    for (const ph of order) {
      st = STATIONS.find((x) => this.stations.get(x)!.phase === ph && this.stations.get(x)!.seats.some((s) => seatOwner(s) === owner)) ?? null;
      if (st) break;
    }
    const idle = { t: "pad-view" as const, mode: "idle" as const, line: "Join a game in the Game Room", myTurn: false, ownerHere };
    if (!st) return idle;
    const l = this.stations.get(st)!;
    const kind = kindOf(st);
    if (kind === "chess") return { ...idle, line: `Chess: ${l.seats[0]?.name ?? "?"} vs ${l.seats[1]?.name ?? "?"}`, sub: "Chess is played on the Mac" };
    const seat = l.seats.findIndex((x) => x.kind === "person" && x.id === owner);
    const waiting = l.phase === "lobby" ? `Waiting for the game to start (${l.seats.length} in)` : undefined;
    if (kind === "darts") {
      const s = l.state as darts.State | null;
      const line = s ? l.seats.map((x, i) => `${x.name} ${s.scores[i] ?? ""}`).join("  ·  ") : "Darts 301";
      const myTurn = l.phase === "playing" && !!s && s.turn === seat && s.winner === null;
      const sub = waiting ?? (s?.winner !== null && s ? `${l.seats[s.winner]?.name ?? "Someone"} wins` : myTurn ? `Your throw, dart ${(s?.darts.length ?? 0) + 1} of 3` : `${l.seats[s?.turn ?? 0]?.name ?? ""} is throwing`);
      return { t: "pad-view", mode: "darts", line, myTurn, ownerHere, sub };
    }
    if (kind === "bowling") {
      const s = l.state as bowling.State | null;
      const total = s ? bowling.totals(s)[seat] ?? 0 : 0;
      const line = s ? `Frame ${s.frame + 1} of ${s.frames}  ·  ${total}` : `Bowling, ${l.opts.frames ?? 10} frames`;
      const myTurn = l.phase === "playing" && !!s && s.turn === seat && !s.done;
      const sub = waiting ?? (s?.done ? `Final score ${total}` : myTurn ? `Your ball ${s?.ball ?? 1}` : `${l.seats[s?.turn ?? 0]?.name ?? ""} is bowling`);
      return { t: "pad-view", mode: "bowling", line, myTurn, ownerHere, sub };
    }
    const s = l.state as draw.State | null;
    if (!s) return { t: "pad-view", mode: "draw", line: "Draw & guess", myTurn: false, ownerHere, sub: waiting };
    const mine = s.drawer === owner;
    const myTurn = l.phase === "playing" && mine && s.phase === "drawing";
    const line = `Round ${s.round} of ${s.rounds}  ·  ${s.scores[owner] ?? 0} points`;
    const drawerName = s.names[s.drawer] ?? "Someone";
    const sub =
      s.phase === "over"
        ? "Game over"
        : mine && s.phase === "choosing"
          ? "Pick your word on the Mac"
          : myTurn
            ? `Draw: ${s.word}`
            : s.phase === "reveal"
              ? `The word was ${s.word}`
              : `${drawerName} is drawing`;
    return { t: "pad-view", mode: "draw", line, myTurn, ownerHere, sub };
  }

  private padRefresh() {
    for (const owner of this.pads.keys()) {
      const v = this.padView(owner);
      const raw = JSON.stringify(v);
      if (this.lastPadView.get(owner) === raw) continue;
      this.lastPadView.set(owner, raw);
      this.hooks.padSend(owner, v);
    }
  }

  /** Stops the timer (shutdown, tests). */
  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.timerAt = null;
  }
}
