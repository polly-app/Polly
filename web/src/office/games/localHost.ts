// The Game Room's host inside the page, for a solo office (spec game-room-play, part B): chess
// against one of my agents, with the same shared rules and the same message shapes as the office
// room (server/src/games.ts), so the chess code never asks where its moves go. Darts, bowling and
// draw & guess need friends, so their messages go nowhere here.
//
// Nothing is stored: a reload starts the tables over. One timer, only while a clock runs or a
// notice shows.

import { chess } from "../../shared/net/games";
import { type GameBoard, type GameClientMessage, type GameEvent, type GameServerMessage, type Seat, type Station, type StationView } from "../../shared/net";

type ChessStation = "chess1" | "chess2";
type Live = { phase: StationView["phase"]; seats: Seat[]; opts: { clock?: boolean }; state: chess.State | null; notice: string | null; noticeUntil: number | null; idleAfter: boolean };

const NOTICE_MS = 4000;
const blank = (): Live => ({ phase: "idle", seats: [], opts: {}, state: null, notice: null, noticeUntil: null, idleAfter: false });
const isChess = (st: Station): st is ChessStation => st === "chess1" || st === "chess2";
const day = (now: number) => new Date(now).toISOString().slice(0, 10);

export class LocalHost {
  private stations = new Map<ChessStation, Live>([
    ["chess1", blank()],
    ["chess2", blank()],
  ]);
  private wins = new Map<string, number>();
  private best: GameBoard["bests"]["chessWins"] = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly deliver: (msg: GameServerMessage) => void,
    private readonly self: () => { id: string; name: string },
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Handles one message as the room would. False when this host has nothing for it. */
  handle(msg: GameClientMessage): boolean {
    if (msg.t === "g-pad-code" || msg.t === "g-aim" || !isChess(msg.st)) return false;
    const st = msg.st;
    const t = this.now();
    switch (msg.t) {
      case "g-join":
        this.join(st);
        break;
      case "g-leave":
        this.leave(st, t);
        break;
      case "g-start":
        this.start(st, msg.opts?.clock === true, t);
        break;
      case "g-agent":
        this.seatAgent(st, msg.agentId, msg.name, msg.look);
        break;
      case "g-act":
        this.act(st, msg.a as chess.Action, msg.asAgent === true, t);
        break;
    }
    return true;
  }

  /** Sends every station again (the store was reset). */
  replay(): void {
    for (const st of this.stations.keys()) this.deliver({ t: "g-view", v: this.view(st) });
    this.deliver({ t: "g-board", b: this.board() });
  }

  /** For tests: the station as held. */
  station(st: ChessStation): Live {
    return this.stations.get(st)!;
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private view(st: ChessStation): StationView {
    const l = this.stations.get(st)!;
    return { st, phase: l.phase, seats: l.seats, game: l.state ? chess.view(l.state) : null, notice: l.notice, pads: [], opts: l.opts };
  }

  private board(): GameBoard {
    const now = [...this.stations]
      .filter(([, l]) => l.phase === "playing")
      .map(([st, l]) => ({ st: st as Station, line: `Chess: ${l.seats[0]?.name ?? "?"} vs ${l.seats[1]?.name ?? "?"}` }));
    return { day: day(this.now()), now, bests: { chessWins: this.best, bowlingHigh: null, dartsCheckout: null, drawTop: null } };
  }

  private changed(st: ChessStation): void {
    this.deliver({ t: "g-view", v: this.view(st) });
    this.deliver({ t: "g-board", b: this.board() });
    this.schedule();
  }

  private emit(st: ChessStation, events: GameEvent[]): void {
    for (const ev of events) this.deliver({ t: "g-event", st, ev });
  }

  private join(st: ChessStation): void {
    const l = this.stations.get(st)!;
    const me = this.self();
    if (l.phase === "playing" || [...this.stations.values()].some((x) => x.phase === "playing" && x.seats.some((s) => s.kind === "person" && s.id === me.id))) return;
    if (l.phase === "lobby" && l.seats.some((s) => s.kind === "person" && s.id === me.id)) return;
    // One lobby at a time.
    for (const [other, x] of this.stations) {
      if (other !== st && x.phase === "lobby" && x.seats.some((s) => s.kind === "person" && s.id === me.id)) {
        this.stations.set(other, blank());
        this.changed(other);
      }
    }
    this.stations.set(st, { ...blank(), phase: "lobby", seats: [{ kind: "person", id: me.id, name: me.name }] });
    this.changed(st);
  }

  private seatAgent(st: ChessStation, agentId: string, name: string, look: string): void {
    const l = this.stations.get(st)!;
    const me = this.self();
    if (l.phase !== "lobby" || l.seats.length !== 1 || l.seats[0].kind !== "person") return;
    this.stations.set(st, { ...l, seats: [l.seats[0], { kind: "agent", owner: me.id, agentId, name, look }] });
    this.changed(st);
  }

  private start(st: ChessStation, clock: boolean, now: number): void {
    const l = this.stations.get(st)!;
    if (l.phase !== "lobby" || l.seats.length !== 2) return;
    const opts = { clock };
    this.stations.set(st, { ...blank(), phase: "playing", seats: l.seats, opts, state: chess.init(l.seats, opts, 0, now) });
    this.changed(st);
  }

  private act(st: ChessStation, a: chess.Action, asAgent: boolean, now: number): void {
    const l = this.stations.get(st)!;
    if (l.phase !== "playing" || !l.state) return;
    const seat = l.seats.findIndex((s) => (asAgent ? s.kind === "agent" : s.kind === "person"));
    if (seat < 0) return;
    if (!asAgent && a.k === "away") return;
    const act: chess.Action = !asAgent && a.k === "move" ? { k: "move", uci: a.uci } : a;
    const r = chess.apply(l.state, seat, act, now);
    if (!r) return;
    this.stations.set(st, { ...l, state: r.s, phase: r.s.result ? "over" : "playing" });
    this.emit(st, r.events);
    if (r.s.result) this.finish(st);
    this.changed(st);
  }

  private leave(st: ChessStation, now: number): void {
    const l = this.stations.get(st)!;
    if (l.phase === "lobby") {
      this.stations.set(st, blank());
      return this.changed(st);
    }
    if (l.phase !== "playing" || !l.state) return;
    // Leaving a game with my own agent ends it with no winner.
    const r = chess.end(l.state, null, "left", now);
    this.stations.set(st, { ...l, state: r.s, phase: "over", notice: `${this.self().name} left`, noticeUntil: now + NOTICE_MS, idleAfter: true });
    this.emit(st, r.events);
    this.changed(st);
  }

  private finish(st: ChessStation): void {
    const s = this.stations.get(st)!.state;
    if (!s?.result?.winner) return;
    const name = this.stations.get(st)!.seats[s.result.winner === "w" ? 0 : 1]?.name;
    if (!name) return;
    const n = (this.wins.get(name) ?? 0) + 1;
    this.wins.set(name, n);
    if (!this.best || n >= this.best.n) this.best = { name, n };
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const due: number[] = [];
    for (const l of this.stations.values()) {
      if (l.noticeUntil !== null) due.push(l.noticeUntil);
      if (l.phase === "playing" && l.state) {
        const at = chess.nextDeadline(l.state);
        if (at !== null) due.push(at);
      }
    }
    if (!due.length) return;
    this.timer = setTimeout(() => this.tick(), Math.max(0, Math.min(...due) - this.now()));
  }

  /** Clocks and notices. */
  tick(): void {
    const now = this.now();
    for (const [st, l] of this.stations) {
      let touched = false;
      let cur = l;
      if (cur.phase === "playing" && cur.state) {
        const r = chess.tick(cur.state, now);
        if (r) {
          cur = { ...cur, state: r.s, phase: r.s.result ? "over" : "playing" };
          this.stations.set(st, cur);
          this.emit(st, r.events);
          if (r.s.result) this.finish(st);
          touched = true;
        }
      }
      if (cur.noticeUntil !== null && now >= cur.noticeUntil) {
        this.stations.set(st, cur.idleAfter ? blank() : { ...cur, notice: null, noticeUntil: null });
        touched = true;
      }
      if (touched) this.changed(st);
    }
    this.schedule();
  }
}
