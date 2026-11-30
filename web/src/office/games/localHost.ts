// The Game Room's host inside the page, for a solo office (spec game-room-play, part B): chess
// against one of my agents, and darts and bowling on my own, with the same shared rules and the
// same message shapes as the office room (server/src/games.ts), so the games never ask where their
// moves go. Draw & guess runs here too, alone: walking into the drawing corner opens its lobby
// (`setCorner`), and I draw every round against the clock (for a demo; with friends it is a
// shared office's game).
//
// Nothing is stored: a reload starts the tables over. One timer, only while a clock runs or a
// notice shows.
//
// A phone pad (through the solo relay, padRelay.ts) plays as me: its throws and aims come in as my
// own (`padInput`), views carry `pads: [me]` while one is connected, and the pad's view and my
// station's events go out through `sink`.

import { bowling, chess, darts, draw, padViewFor, padWantsEvent, type PadStation } from "../../shared/net/games";
import { type GameBoard, type GameClientMessage, type GameEvent, type GameServerMessage, type PadView, padStrokesFit, type Seat, type Station, type StationView, type Stroke } from "../../shared/net";

/** Where the pad's view and events go (the solo relay), if anywhere. */
export type PadSink = { view(v: PadView): void; event(st: "darts" | "bowling" | "draw", ev: GameEvent): void };

type ChessStation = "chess1" | "chess2";
type Live = { phase: StationView["phase"]; seats: Seat[]; opts: { clock?: boolean }; state: chess.State | null; notice: string | null; noticeUntil: number | null; idleAfter: boolean };

const NOTICE_MS = 4000;
const blank = (): Live => ({ phase: "idle", seats: [], opts: {}, state: null, notice: null, noticeUntil: null, idleAfter: false });
const isChess = (st: Station): st is ChessStation => st === "chess1" || st === "chess2";

/** Darts and bowling, played alone here. */
type SoloStation = "darts" | "bowling";
type SoloLive = { phase: StationView["phase"]; seats: Seat[]; opts: { frames?: 5 | 10 }; state: darts.State | bowling.State | null };
const blankSolo = (): SoloLive => ({ phase: "idle", seats: [], opts: {}, state: null });
const isSolo = (st: Station): st is SoloStation => st === "darts" || st === "bowling";
/** A new game's seed (the bowling roll and the darts' wobble read it). */
const newSeed = (): number => Math.floor(Math.random() * 0x7fffffff);
const day = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Draw & guess, alone. */
type DrawLive = { phase: StationView["phase"]; seats: Seat[]; state: draw.State | null };
const blankDraw = (): DrawLive => ({ phase: "idle", seats: [], state: null });
/** The drawing so far sent to a pad that comes mid-round fits one relay frame (16 KB). */
const RELAY_STROKES_CHARS = 14_000;

export class LocalHost {
  private stations = new Map<ChessStation, Live>([
    ["chess1", blank()],
    ["chess2", blank()],
  ]);
  private solo = new Map<SoloStation, SoloLive>([
    ["darts", blankSolo()],
    ["bowling", blankSolo()],
  ]);
  private drawing: DrawLive = blankDraw();
  private corner = false;
  /** The drawing so far this round, for a pad that comes mid-round. */
  private strokes: Stroke[] = [];
  private wins = new Map<string, number>();
  private best: GameBoard["bests"]["chessWins"] = null;
  private bowlingHigh: GameBoard["bests"]["bowlingHigh"] = null;
  private dartsCheckout: GameBoard["bests"]["dartsCheckout"] = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** A phone pad is connected. */
  private pad = false;
  private lastPadView = "";
  /** The pad's way out (set by the store once the relay exists). */
  sink: PadSink | null = null;

  constructor(
    private readonly deliver: (msg: GameServerMessage) => void,
    private readonly self: () => { id: string; name: string },
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Handles one message as the room would. False when this host has nothing for it. */
  handle(msg: GameClientMessage): boolean {
    if (msg.t === "g-pad-code") return false;
    if (isSolo(msg.st)) {
      this.handleSolo(msg.st, msg);
      return true;
    }
    if (msg.st === "draw") {
      this.handleDraw(msg);
      return true;
    }
    if (msg.t === "g-aim" || !isChess(msg.st)) return false;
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

  /** A phone pad came or went. */
  setPad(on: boolean): void {
    if (this.pad === on) return;
    this.pad = on;
    for (const st of this.stations.keys()) this.deliver({ t: "g-view", v: this.view(st) });
    for (const st of this.solo.keys()) this.deliver({ t: "g-view", v: this.soloView(st) });
    this.deliver({ t: "g-view", v: this.drawView() });
    this.padRefresh(true);
    // A pad that comes mid-round gets the drawing so far.
    if (on && this.sink && this.drawing.phase === "playing" && this.strokes.length) this.sink.event("draw", { k: "strokes-all", s: padStrokesFit(this.strokes, RELAY_STROKES_CHARS) } as unknown as GameEvent);
  }

  get padConnected(): boolean {
    return this.pad;
  }

  /** The pad's throw or aim, as mine. Aims come back to this page so the lane and the board show them. */
  padInput(msg: Extract<GameClientMessage, { t: "g-act" | "g-aim" }>): void {
    if (msg.t === "g-act") {
      if (msg.asAgent) return;
      void this.handle(msg);
      return;
    }
    if (msg.st !== "darts" && msg.st !== "bowling") return;
    const l = this.solo.get(msg.st)!;
    const me = this.self();
    if (l.phase !== "playing" || !l.seats.some((s) => s.kind === "person" && s.id === me.id)) return;
    this.deliver({ t: "g-aim", st: msg.st, who: me.id, v: msg.v });
  }

  /** The pad's view now (sent even when unchanged, for a relay that just came back). */
  padViewNow(): PadView {
    const v = this.padView();
    this.lastPadView = JSON.stringify(v);
    return { ...v, at: this.now() };
  }

  private padView(): PadView {
    const get = (st: Station): PadStation | undefined =>
      isChess(st) ? this.stations.get(st) : isSolo(st) ? this.solo.get(st) : st === "draw" ? { ...this.drawing, opts: {} } : undefined;
    return padViewFor(this.self().id, get, true);
  }

  /** Sends the pad's view when it changed (or always with `force`). */
  private padRefresh(force = false): void {
    if (!this.sink) return;
    const v = this.padView();
    const raw = JSON.stringify(v);
    if (!force && raw === this.lastPadView) return;
    this.lastPadView = raw;
    this.sink.view({ ...v, at: this.now() });
  }

  private padEvent(st: Station, ev: GameEvent): void {
    if (!this.sink || (st !== "darts" && st !== "bowling" && st !== "draw") || !padWantsEvent(st, ev, this.self().id)) return;
    this.sink.event(st, ev);
  }

  /** Person ids with a pad at a station: me, while one is connected and I sit there. */
  private padsAt(seats: Seat[]): string[] {
    const id = this.self().id;
    return this.pad && seats.some((s) => s.kind === "person" && s.id === id) ? [id] : [];
  }

  /** Sends every station again (the store was reset). */
  replay(): void {
    for (const st of this.stations.keys()) this.deliver({ t: "g-view", v: this.view(st) });
    for (const st of this.solo.keys()) this.deliver({ t: "g-view", v: this.soloView(st) });
    this.deliver({ t: "g-view", v: this.drawView() });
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
    return { st, phase: l.phase, seats: l.seats, game: l.state ? chess.view(l.state) : null, notice: l.notice, pads: this.padsAt(l.seats), opts: l.opts };
  }

  private board(): GameBoard {
    const now = [...this.stations]
      .filter(([, l]) => l.phase === "playing")
      .map(([st, l]) => ({ st: st as Station, line: `Chess: ${l.seats[0]?.name ?? "?"} vs ${l.seats[1]?.name ?? "?"}` }));
    for (const [st, l] of this.solo) if (l.phase === "playing") now.push({ st, line: `${st === "darts" ? "Darts" : "Bowling"}: ${l.seats[0]?.name ?? "?"}` });
    if (this.drawing.phase === "playing") now.push({ st: "draw", line: `Draw & guess: ${this.drawing.seats[0]?.name ?? "?"}` });
    return { day: day(this.now()), now, bests: { chessWins: this.best, bowlingHigh: this.bowlingHigh, dartsCheckout: this.dartsCheckout, drawTop: null } };
  }

  // --- draw & guess, alone --------------------------------------------------------------------------

  /** For tests: the draw station as held. */
  drawStation(): DrawLive {
    return this.drawing;
  }

  /** I walked into the drawing corner or out of it: the lobby opens and closes; walking out ends a game. */
  setCorner(on: boolean): void {
    if (this.corner === on) return;
    this.corner = on;
    const me = this.self();
    const d = this.drawing;
    if (on && (d.phase === "idle" || d.phase === "over")) this.drawing = { ...blankDraw(), phase: "lobby", seats: [{ kind: "person", id: me.id, name: me.name }] };
    else if (!on && d.phase === "playing" && d.state) {
      const r = draw.removePlayer(d.state, me.id, this.now());
      this.drawing = { ...d, state: r.s, phase: "over" };
      this.drawEmit(r.events);
      this.drawing = blankDraw();
    } else if (!on) this.drawing = blankDraw();
    else return;
    this.drawChanged();
  }

  private drawView(): StationView {
    const d = this.drawing;
    return { st: "draw", phase: d.phase, seats: d.seats, game: d.state ? draw.view(d.state, this.self().id) : null, notice: null, pads: this.padsAt(d.seats), opts: {} };
  }

  private drawChanged(): void {
    this.deliver({ t: "g-view", v: this.drawView() });
    this.deliver({ t: "g-board", b: this.board() });
    this.padRefresh();
    this.schedule();
  }

  /** The game's events to the page and the pad; the drawing so far is kept for a pad that comes later. */
  private drawEmit(events: draw.Event[]): void {
    for (const ev of events) {
      if (ev.k === "strokes") this.strokes.push(...ev.s);
      else if (ev.k === "clear") this.strokes = [];
      else if (ev.k === "undo") this.strokes = draw.undoStrokes(this.strokes);
      const { to: _to, ...rest } = ev;
      this.deliver({ t: "g-event", st: "draw", ev: rest as GameEvent });
      this.padEvent("draw", ev as GameEvent & { to?: string[] });
    }
  }

  private handleDraw(msg: GameClientMessage): void {
    const d = this.drawing;
    const now = this.now();
    const me = this.self();
    if (msg.t === "g-start") {
      if ((d.phase !== "lobby" && d.phase !== "over") || !this.corner) return;
      const seats: Seat[] = [{ kind: "person", id: me.id, name: me.name }];
      this.drawing = { phase: "playing", seats, state: draw.init(seats, {}, newSeed(), now) };
      this.drawEmit([{ k: "clear" }]);
      return this.drawChanged();
    }
    if (msg.t === "g-leave") {
      if (d.phase === "idle") return;
      this.drawing = this.corner ? { ...blankDraw(), phase: "lobby", seats: [{ kind: "person", id: me.id, name: me.name }] } : blankDraw();
      return this.drawChanged();
    }
    if (msg.t !== "g-act" || d.phase !== "playing" || !d.state || msg.asAgent) return;
    const a = msg.a as draw.Action;
    const r = draw.apply(d.state, me.id, a, now);
    if (!r) return;
    this.drawing = { ...d, state: r.s, phase: r.s.phase === "over" ? "over" : "playing" };
    this.drawEmit(r.events);
    // Stroke batches change nothing in the view.
    if (a.k === "strokes" || a.k === "clear" || a.k === "undo") return;
    this.drawChanged();
  }

  /** The draw game's clock: the auto pick, the hints, the round's end, the next round. */
  private drawTick(now: number): void {
    const d = this.drawing;
    if (d.phase !== "playing" || !d.state) return;
    let s = d.state;
    let touched = false;
    for (let i = 0; i < 8; i++) {
      const r = draw.tick(s, now);
      if (!r) break;
      s = r.s;
      touched = true;
      this.drawEmit(r.events);
    }
    if (!touched) return;
    this.drawing = { ...d, state: s, phase: s.phase === "over" ? "over" : "playing" };
    this.deliver({ t: "g-view", v: this.drawView() });
    this.deliver({ t: "g-board", b: this.board() });
    this.padRefresh();
  }

  // --- darts and bowling, alone -----------------------------------------------------------------

  /** For tests: a darts or bowling station as held. */
  soloStation(st: SoloStation): SoloLive {
    return this.solo.get(st)!;
  }

  private soloView(st: SoloStation): StationView {
    const l = this.solo.get(st)!;
    const game = l.state ? (st === "darts" ? darts.view(l.state as darts.State) : bowling.view(l.state as bowling.State)) : null;
    return { st, phase: l.phase, seats: l.seats, game, notice: null, pads: this.padsAt(l.seats), opts: l.opts };
  }

  private soloChanged(st: SoloStation): void {
    this.deliver({ t: "g-view", v: this.soloView(st) });
    this.deliver({ t: "g-board", b: this.board() });
    this.padRefresh();
  }

  private handleSolo(st: SoloStation, msg: GameClientMessage): void {
    const l = this.solo.get(st)!;
    const me = this.self();
    switch (msg.t) {
      case "g-join": {
        if (l.phase === "playing" || this.inGame(me.id)) return;
        if (l.phase === "lobby" && l.seats.length) return;
        this.leaveLobbies(me.id);
        this.solo.set(st, { ...blankSolo(), phase: "lobby", seats: [{ kind: "person", id: me.id, name: me.name }] });
        return this.soloChanged(st);
      }
      case "g-leave":
        if (l.phase === "idle") return;
        this.solo.set(st, blankSolo());
        return this.soloChanged(st);
      case "g-start": {
        if (l.phase !== "lobby" || l.seats.length < 1) return;
        const opts = st === "bowling" ? { frames: msg.opts?.frames === 5 ? (5 as const) : (10 as const) } : {};
        const state = st === "darts" ? darts.init(l.seats, opts, newSeed()) : bowling.init(l.seats, opts, newSeed());
        this.solo.set(st, { phase: "playing", seats: l.seats, opts, state });
        return this.soloChanged(st);
      }
      case "g-act": {
        if (l.phase !== "playing" || !l.state || msg.asAgent) return;
        const r = st === "darts" ? darts.apply(l.state as darts.State, 0, msg.a as darts.Action) : bowling.apply(l.state as bowling.State, 0, msg.a as bowling.Action);
        if (!r) return;
        const over = st === "darts" ? (r.s as darts.State).winner !== null : (r.s as bowling.State).done;
        this.solo.set(st, { ...l, state: r.s, phase: over ? "over" : "playing" });
        for (const ev of r.events) {
          this.deliver({ t: "g-event", st, ev: ev as GameEvent });
          this.padEvent(st, ev as GameEvent);
        }
        if (over) this.soloFinish(st);
        return this.soloChanged(st);
      }
    }
  }

  private soloFinish(st: SoloStation): void {
    const l = this.solo.get(st)!;
    const name = l.seats[0]?.name;
    if (!name || !l.state) return;
    if (st === "darts") {
      const s = l.state as darts.State;
      if (s.winner !== null && s.best !== null && (!this.dartsCheckout || s.best > this.dartsCheckout.n)) this.dartsCheckout = { name, n: s.best };
    } else {
      const n = bowling.totals(l.state as bowling.State)[0] ?? 0;
      if (n > 0 && (!this.bowlingHigh || n > this.bowlingHigh.n)) this.bowlingHigh = { name, n };
    }
  }

  /** I am playing a game at some station. */
  private inGame(id: string): boolean {
    const mine = (x: { phase: StationView["phase"]; seats: Seat[] }) => x.phase === "playing" && x.seats.some((s) => s.kind === "person" && s.id === id);
    return [...this.stations.values()].some(mine) || [...this.solo.values()].some(mine);
  }

  /** One lobby at a time: leaves every lobby I am waiting in. */
  private leaveLobbies(id: string): void {
    const waiting = (x: { phase: StationView["phase"]; seats: Seat[] }) => x.phase === "lobby" && x.seats.some((s) => s.kind === "person" && s.id === id);
    for (const [st, x] of this.stations)
      if (waiting(x)) {
        this.stations.set(st, blank());
        this.changed(st);
      }
    for (const [st, x] of this.solo)
      if (waiting(x)) {
        this.solo.set(st, blankSolo());
        this.soloChanged(st);
      }
  }

  private changed(st: ChessStation): void {
    this.deliver({ t: "g-view", v: this.view(st) });
    this.deliver({ t: "g-board", b: this.board() });
    this.padRefresh();
    this.schedule();
  }

  private emit(st: ChessStation, events: GameEvent[]): void {
    for (const ev of events) this.deliver({ t: "g-event", st, ev });
  }

  private join(st: ChessStation): void {
    const l = this.stations.get(st)!;
    const me = this.self();
    if (l.phase === "playing" || this.inGame(me.id)) return;
    if (l.phase === "lobby" && l.seats.some((s) => s.kind === "person" && s.id === me.id)) return;
    this.leaveLobbies(me.id);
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
    if (this.drawing.phase === "playing" && this.drawing.state) {
      const at = draw.nextDeadline(this.drawing.state);
      if (at !== null) due.push(at);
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
    this.drawTick(now);
    this.schedule();
  }
}
