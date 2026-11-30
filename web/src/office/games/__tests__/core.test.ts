// The Game Room's client core (spec game-room-play, part B): station proximity, the store's
// handling of room frames, the page's own chess host, the prompt and key rules, the pad link and
// the game board's painter.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameServerMessage, PadView, StationView } from "../../../shared/net";

const fake = vi.hoisted(() => ({
  presenceState: { selfId: "ada", status: "live", people: [] as { id: string; name: string; avatar: string }[] },
  sent: [] as Record<string, unknown>[],
  extra: new Set<(raw: unknown) => void>(),
}));

vi.mock("../../multiplayer/session", () => ({
  presence: { get: () => fake.presenceState, subscribe: () => () => {} },
  usePresence: () => fake.presenceState,
  peers: new Map(),
  savedName: () => "Ada",
  extraHandlers: fake.extra,
  sendExtra: (msg: Record<string, unknown>) => (fake.sent.push(msg), true),
}));

// On the Game Room floor for the page's own host (joining needs it).
// The keys free the cursor through the world's mouse look, which needs a browser window.
vi.mock("../../explore/input", () => ({ releaseMouse: () => undefined, armMouseLook: () => undefined }));
vi.mock("../stations", async (load) => ({ ...(await load<typeof import("../stations")>()), onGameFloorNow: () => true }));

import { gameRoomLayout } from "../../interior/gameRoom";
import { gameKeyAction } from "../gameKeys";
import { cursorWanted } from "../cursor";
import { promptFor } from "../prompt";
import { paintBoard } from "../boardPaint";
import { aimOf, gameStore, type GameState, myStation, onGameEvent, receive, sendGame } from "../gameStore";
import { LocalHost } from "../localHost";
import { padLink } from "../padCard";
import { chessSeat, nearStation, promptCircles } from "../stations";

const view = (v: Partial<StationView> & Pick<StationView, "st">): StationView => ({ phase: "idle", seats: [], game: null, notice: null, pads: [], opts: {}, ...v });
const ada = { kind: "person" as const, id: "ada", name: "Ada" };
const bo = { kind: "person" as const, id: "bo", name: "Bo" };

beforeEach(() => {
  gameStore.reset();
  fake.sent.length = 0;
  fake.presenceState.status = "live";
});

describe("stations", () => {
  it("finds the station whose prompt circle holds a point", () => {
    for (const c of promptCircles()) expect(nearStation(c.x, c.z)).toBe(c.st);
    const g = gameRoomLayout();
    expect(nearStation(g.darts.prompt.x + g.darts.prompt.r + 0.1, g.darts.prompt.z)).toBe(null);
  });

  it("gives each chess seat its chair", () => {
    const g = gameRoomLayout();
    expect(chessSeat("chess2", 1)).toEqual(g.chess[1].seats[1]);
    expect(chessSeat("darts", 0)).toBe(null);
  });
});

describe("the store", () => {
  it("keeps views, finds my station and hears events", () => {
    receive({ t: "g-view", v: view({ st: "darts", phase: "lobby", seats: [bo, ada] }) });
    expect(myStation()).toBe("darts");
    receive({ t: "g-view", v: view({ st: "chess1", phase: "playing", seats: [ada, bo] }) });
    expect(myStation()).toBe("chess1");
    const heard: string[] = [];
    const off = onGameEvent("chess1", (ev) => heard.push(ev.k));
    receive({ t: "g-event", st: "chess1", ev: { k: "move", seat: 0, uci: "e2e4", san: "e4", fallback: false } });
    receive({ t: "g-event", st: "darts", ev: { k: "over", winner: 0 } });
    off();
    receive({ t: "g-event", st: "chess1", ev: { k: "over", result: { winner: "w", why: "resign" } } });
    expect(heard).toEqual(["move"]);
  });

  it("keeps the drawing from stroke events, undo and clear", () => {
    const s = (c: number, j?: 1) => ({ c, w: 0 as const, p: [1, 2, 3, 4], ...(j ? { j } : {}) });
    receive({ t: "g-event", st: "draw", ev: { k: "strokes", s: [s(0), s(1)] } } as GameServerMessage);
    receive({ t: "g-event", st: "draw", ev: { k: "strokes", s: [s(1, 1)] } } as GameServerMessage);
    expect(gameStore.get().strokes).toHaveLength(3);
    receive({ t: "g-event", st: "draw", ev: { k: "undo" } } as GameServerMessage);
    expect(gameStore.get().strokes).toHaveLength(1);
    receive({ t: "g-event", st: "draw", ev: { k: "clear" } } as GameServerMessage);
    expect(gameStore.get().strokes).toHaveLength(0);
    receive({ t: "g-strokes-all", strokes: [s(2), s(3)] });
    expect(gameStore.get().strokes).toHaveLength(2);
  });

  it("keeps live aims out of the store", () => {
    let calls = 0;
    const off = gameStore.subscribe(() => calls++);
    receive({ t: "g-aim", st: "darts", who: "bo", v: [0.01, 0.02] });
    off();
    expect(calls).toBe(0);
    expect(aimOf("darts", "bo")?.v).toEqual([0.01, 0.02]);
  });

  it("hides a finished game I closed until the station moves on", () => {
    receive({ t: "g-view", v: view({ st: "bowling", phase: "over", seats: [ada, bo] }) });
    expect(myStation()).toBe("bowling");
    gameStore.set({ closed: ["bowling"] });
    expect(myStation()).toBe(null);
    receive({ t: "g-view", v: view({ st: "bowling", phase: "lobby", seats: [ada] }) });
    expect(gameStore.get().closed).toEqual([]);
    expect(myStation()).toBe("bowling");
  });

  it("sends to the room in a shared office, and to the page's host alone", () => {
    expect(sendGame({ t: "g-join", st: "darts" })).toBe(true);
    expect(fake.sent).toEqual([{ t: "g-join", st: "darts" }]);
    fake.presenceState.status = "idle";
    fake.sent.length = 0;
    expect(sendGame({ t: "g-join", st: "darts" })).toBe(true);
    expect(gameStore.get().views.darts?.phase).toBe("lobby");
    expect(sendGame({ t: "g-join", st: "chess2" })).toBe(true);
    expect(fake.sent).toEqual([]);
    // One lobby at a time: joining chess left the darts lobby.
    expect(gameStore.get().views.darts?.phase).toBe("idle");
    expect(gameStore.get().views.chess2?.phase).toBe("lobby");
    expect(myStation(gameStore.get(), "me")).toBe("chess2");
  });
});

describe("the page's chess host", () => {
  it("plays a game against my agent with the shared rules", () => {
    const out: GameServerMessage[] = [];
    let t = 1000;
    const host = new LocalHost((m) => out.push(m), () => ({ id: "me", name: "Ada" }), () => t);
    host.handle({ t: "g-join", st: "chess1" });
    host.handle({ t: "g-start", st: "chess1" });
    expect(host.station("chess1").phase).toBe("lobby");
    host.handle({ t: "g-agent", st: "chess1", agentId: "a1", name: "Rook", look: "Female_Adult_01" });
    host.handle({ t: "g-start", st: "chess1", opts: { clock: true } });
    expect(host.station("chess1").phase).toBe("playing");
    // The agent cannot move on my turn; I can.
    host.handle({ t: "g-act", st: "chess1", a: { k: "move", uci: "e7e5" }, asAgent: true });
    host.handle({ t: "g-act", st: "chess1", a: { k: "move", uci: "f2f3" } });
    t += 2000;
    host.handle({ t: "g-act", st: "chess1", a: { k: "move", uci: "e7e5", remark: "Classic." }, asAgent: true });
    const s = host.station("chess1").state!;
    expect(s.san).toEqual(["f3", "e5"]);
    expect(s.clock!.b).toBe(10 * 60_000 - 2000);
    const events = out.filter((m) => m.t === "g-event").map((m) => (m as { ev: { k: string } }).ev.k);
    expect(events).toEqual(["move", "move", "say"]);
    // Fool's mate: I lose, and the agent's win goes on the day's board.
    host.handle({ t: "g-act", st: "chess1", a: { k: "move", uci: "g2g4" } });
    expect(host.station("chess1").state!.result).toBe(null);
    host.handle({ t: "g-act", st: "chess1", a: { k: "move", uci: "d8h4" }, asAgent: true });
    expect(host.station("chess1").phase).toBe("over");
    const board = out.filter((m) => m.t === "g-board").pop() as Extract<GameServerMessage, { t: "g-board" }>;
    expect(board.b.bests.chessWins).toEqual({ name: "Rook", n: 1 });
    host.stop();
  });

  it("ends a game I leave with no winner, then goes idle after the notice", () => {
    const out: GameServerMessage[] = [];
    let t = 0;
    const host = new LocalHost((m) => out.push(m), () => ({ id: "me", name: "Ada" }), () => t);
    host.handle({ t: "g-join", st: "chess2" });
    host.handle({ t: "g-agent", st: "chess2", agentId: "a1", name: "Rook", look: "Female_Adult_01" });
    host.handle({ t: "g-start", st: "chess2" });
    host.handle({ t: "g-leave", st: "chess2" });
    expect(host.station("chess2").state!.result).toEqual({ winner: null, why: "left" });
    expect(host.station("chess2").notice).toBe("Ada left");
    t = 5000;
    host.tick();
    expect(host.station("chess2").phase).toBe("idle");
    host.stop();
  });

  it("plays darts and bowling alone", () => {
    const out: GameServerMessage[] = [];
    const host = new LocalHost((m) => out.push(m), () => ({ id: "me", name: "Ada" }));
    expect(host.handle({ t: "g-join", st: "darts" })).toBe(true);
    host.handle({ t: "g-start", st: "darts" });
    expect(host.soloStation("darts").phase).toBe("playing");
    host.handle({ t: "g-act", st: "darts", a: { k: "throw", aim: [0, 0.1], power: 0.5, wobble: 0 } });
    expect(out.some((m) => m.t === "g-event" && m.st === "darts")).toBe(true);
    // Bowling, five frames, after leaving darts.
    host.handle({ t: "g-leave", st: "darts" });
    host.handle({ t: "g-join", st: "bowling" });
    host.handle({ t: "g-start", st: "bowling", opts: { frames: 5 } });
    expect(host.soloStation("bowling").phase).toBe("playing");
    expect(host.handle({ t: "g-pad-code" })).toBe(false);
  });

  it("plays draw & guess alone: the corner opens the lobby, the clock runs the rounds, walking out ends it", () => {
    let t = 1000;
    const out: GameServerMessage[] = [];
    const host = new LocalHost((m) => out.push(m), () => ({ id: "me", name: "Ada" }), () => t);
    host.handle({ t: "g-start", st: "draw" });
    expect(host.drawStation().phase).toBe("idle");
    host.setCorner(true);
    expect(host.drawStation().phase).toBe("lobby");
    host.handle({ t: "g-start", st: "draw" });
    expect(host.drawStation().phase).toBe("playing");
    expect(host.drawStation().state?.drawer).toBe("me");
    host.handle({ t: "g-act", st: "draw", a: { k: "pick", i: 1 } });
    expect(host.drawStation().state?.phase).toBe("drawing");
    host.handle({ t: "g-act", st: "draw", a: { k: "strokes", s: [{ c: 0, w: 0, p: [1, 1, 2, 2] }] } });
    expect(out.some((m) => m.t === "g-event" && m.st === "draw" && (m.ev as { k: string }).k === "strokes")).toBe(true);
    // Each round runs out on its clock; two rounds, then the game is over.
    for (let i = 0; i < 12 && host.drawStation().phase === "playing"; i++) {
      t += 100_000;
      host.tick();
    }
    expect(host.drawStation().phase).toBe("over");
    host.setCorner(false);
    expect(host.drawStation().phase).toBe("idle");
    host.stop();
  });

  it("gives draw & guess to my phone alone: its view, its events, and the drawing so far when it comes mid-round", () => {
    let t = 1000;
    const views: { mode: string; d?: unknown }[] = [];
    const events: { k: string }[] = [];
    const host = new LocalHost(() => undefined, () => ({ id: "me", name: "Ada" }), () => t);
    host.sink = { view: (v) => views.push(v), event: (_st, ev) => events.push(ev as { k: string }) };
    host.setCorner(true);
    host.handle({ t: "g-start", st: "draw" });
    expect(views.at(-1)?.mode).toBe("draw");
    // The phone picks and draws as me.
    host.padInput({ t: "g-act", st: "draw", a: { k: "pick", i: 0 } });
    expect(host.drawStation().state?.phase).toBe("drawing");
    host.padInput({ t: "g-act", st: "draw", a: { k: "strokes", s: [{ c: 1, w: 0, p: [10, 10, 20, 20] }] } });
    expect(events.some((e) => e.k === "strokes")).toBe(true);
    // A phone that connects now gets the drawing so far.
    events.length = 0;
    host.setPad(true);
    expect(events.map((e) => e.k)).toContain("strokes-all");
    t += 1;
    host.stop();
  });
});

describe("prompt and keys", () => {
  it("says what a station offers", () => {
    expect(promptFor("darts", null, false, "me")).toEqual({ key: true, text: "Join darts" });
    expect(promptFor("chess1", null, false, "me")).toEqual({ key: true, text: "Join chess" });
    expect(promptFor("bowling", view({ st: "bowling", phase: "playing", seats: [bo] }), true, "ada")).toBe(null);
    expect(promptFor("chess2", view({ st: "chess2", phase: "lobby", seats: [bo, ada] }), true, "cy")).toEqual({ key: false, text: "Chess is full" });
    expect(promptFor("darts", view({ st: "darts", phase: "lobby", seats: [ada] }), true, "ada")).toBe(null);
  });

  it("maps E, Esc and Enter to what they do now", () => {
    let s: GameState = { ...gameStore.get(), near: "darts" };
    expect(gameKeyAction("KeyE", s, "ada", true, true)).toEqual({ kind: "join" });
    // Alone in my office too: darts and bowling are played solo.
    expect(gameKeyAction("KeyE", s, "ada", false, true)).toEqual({ kind: "join" });
    expect(gameKeyAction("KeyE", s, "ada", true, false)).toBe(null);
    s = { ...s, views: { darts: view({ st: "darts", phase: "playing", seats: [ada, bo] }) } };
    expect(gameKeyAction("KeyE", s, "ada", true, true)).toBe(null);
    expect(gameKeyAction("Escape", s, "ada", true, true)).toEqual({ kind: "confirm" });
    expect(gameKeyAction("Escape", { ...s, confirmLeave: true }, "ada", true, true)).toEqual({ kind: "stay" });
    s = { ...s, views: { darts: view({ st: "darts", phase: "lobby", seats: [ada] }) } };
    // In a lobby Esc frees the cursor, it never leaves.
    expect(gameKeyAction("Escape", s, "ada", true, true)).toEqual({ kind: "free" });
    const drawing = view({ st: "draw", phase: "playing", seats: [ada, bo], game: { phase: "drawing", drawer: "bo" } as never });
    s = { ...gameStore.get(), views: { draw: drawing } };
    expect(gameKeyAction("Enter", s, "ada", true, true)).toEqual({ kind: "guess" });
    expect(gameKeyAction("Enter", s, "bo", true, true)).toBe(null);
    expect(gameKeyAction("Escape", s, "ada", true, true)).toBe(null);
  });
});

describe("pad and board", () => {
  it("links a pad code under the server's /pad/, a solo office's under /pad/solo/", () => {
    const code = `${"A".repeat(16)}.${"a".repeat(32)}`;
    expect(padLink(code, "https://polly.example", false)).toBe(`https://polly.example/pad/${code}`);
    expect(padLink(code, "https://polly.example", true)).toBe(`https://polly.example/pad/solo/${code}`);
  });

  it("plays a phone pad's throws as mine and sends the pad its view and events", () => {
    const out: GameServerMessage[] = [];
    const views: PadView[] = [];
    const events: string[] = [];
    const host = new LocalHost((m) => out.push(m), () => ({ id: "me", name: "Ada" }), () => 1000);
    host.sink = { view: (v) => views.push(v), event: (_st, ev) => events.push(ev.k) };
    host.handle({ t: "g-join", st: "bowling" });
    host.handle({ t: "g-start", st: "bowling", opts: { frames: 5 } });
    expect(views.at(-1)).toMatchObject({ mode: "bowling", myTurn: true, d: { k: "bowling", frames: 5 } });
    host.setPad(true);
    const v = out.filter((m): m is Extract<GameServerMessage, { t: "g-view" }> => m.t === "g-view" && m.v.st === "bowling").at(-1)!;
    expect(v.v.pads).toEqual(["me"]);
    host.padInput({ t: "g-aim", st: "bowling", v: [0.2, 0] });
    expect(out.at(-1)).toEqual({ t: "g-aim", st: "bowling", who: "me", v: [0.2, 0] });
    host.padInput({ t: "g-act", st: "bowling", a: { k: "throw", input: { stand: 0.05, aim: 0, speed: 8, curve: 0 } } });
    expect(events).toEqual(["roll"]);
    expect((views.at(-1)?.d as { marks: string[][] }).marks.length).toBe(1);
    // An unchanged view is not sent again.
    const n = views.length;
    host.handle({ t: "g-leave", st: "darts" });
    expect(views.length).toBe(n);
  });

  it("paints the game board with and without a day", () => {
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k in t ? t[k as string] : k === "measureText" ? () => ({ width: 10 }) : (...a: unknown[]) => void calls.push(`${String(k)}:${a.length}`)),
      set: (t, k, v) => ((t[k as string] = v), true),
    }) as unknown as CanvasRenderingContext2D;
    paintBoard(ctx, 1280, 720, null);
    paintBoard(ctx, 1280, 720, { day: "2026-11-24", now: [{ st: "chess1", line: "Chess: Ada vs Bo" }], bests: { chessWins: { name: "Ada", n: 2 }, bowlingHigh: null, dartsCheckout: { name: "Bo", n: 81 }, drawTop: null } });
    expect(calls.some((c) => c.startsWith("fillText"))).toBe(true);
  });
});

describe("the cursor in the Game Room", () => {
  it("is freed as soon as I join any station, lobby, game or end card", () => {
    const base = gameStore.get();
    for (const st of ["chess1", "darts", "bowling"] as const) {
      for (const phase of ["lobby", "playing", "over"] as const) {
        const s: GameState = { ...base, views: { [st]: view({ st, phase, seats: [ada] }) } };
        expect(cursorWanted(s, myStation(s, "ada"), false)).toBe(st);
      }
    }
    expect(cursorWanted({ ...base, views: {} }, null, false)).toBe(null);
  });

  it("is freed in the drawing corner for its Start and end cards, not mid-round", () => {
    const base = gameStore.get();
    const lobby: GameState = { ...base, views: { draw: view({ st: "draw", phase: "lobby", seats: [ada] }) } };
    expect(cursorWanted(lobby, myStation(lobby, "ada"), true)).toBe("draw-card");
    expect(cursorWanted({ ...lobby, views: { draw: view({ st: "draw", phase: "lobby", seats: [bo] }) } }, null, true)).toBe("draw-card");
    expect(cursorWanted({ ...lobby, views: { draw: view({ st: "draw", phase: "lobby", seats: [bo] }) } }, null, false)).toBe(null);
    const playing: GameState = { ...base, views: { draw: view({ st: "draw", phase: "playing", seats: [ada, bo] }) } };
    expect(cursorWanted(playing, myStation(playing, "ada"), true)).toBe(null);
    // My own turn to draw with the mouse wants it; with my phone connected the phone draws.
    const myTurn = { ...playing, views: { draw: view({ st: "draw", phase: "playing", seats: [ada], game: { drawer: "ada", phase: "drawing" } as unknown as StationView["game"] }) } };
    expect(cursorWanted(myTurn, "draw", true, "ada")).toBe("draw-turn");
    const onPhone = { ...playing, views: { draw: view({ st: "draw", phase: "playing", seats: [ada], pads: ["ada"], game: { drawer: "ada", phase: "drawing" } as unknown as StationView["game"] }) } };
    expect(cursorWanted(onPhone, "draw", true, "ada")).toBe(null);
  });
});
