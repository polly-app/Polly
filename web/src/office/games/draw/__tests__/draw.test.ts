// Draw & guess on the page (spec game-room-play, C1): the stroke painter, cutting a long stroke into
// pieces, the leaderboard's order, and the corner screen's painter in every phase.

import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_BYTES, type StationView, type Stroke, STROKE_POINTS_MAX, STROKES_MAX } from "../../../../shared/net";
import type { View as DrawView } from "../../../../shared/net/games/draw/rules";
import { DRAW_COLOURS, DRAW_PAPER, DRAW_WIDTHS, ERASER_WIDTH } from "../../../../shared/net/games/draw/palette";
import { cutPieces, drawerLine, type LiveStroke, leaderboard, paintStroke, paintStrokes, PIECE_MAX, timeLeft } from "../paint";
import { paintDraw, stageLine } from "../screen";

type Call = { fn: string; args: unknown[]; style?: unknown; width?: unknown };

/** A 2D context that records calls and the style each was made with. */
function mockCtx() {
  const calls: Call[] = [];
  const t: Record<string, unknown> = {};
  const ctx = new Proxy(t, {
    get: (o, k) => (k in o ? o[k as string] : k === "measureText" ? (s: string) => ({ width: s.length * 10 }) : (...args: unknown[]) => void calls.push({ fn: String(k), args, style: o.strokeStyle ?? o.fillStyle, width: o.lineWidth })),
    set: (o, k, v) => ((o[k as string] = v), true),
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, t };
}

describe("the stroke painter", () => {
  it("scales the 0..1000 space into the square and the widths with it", () => {
    const { ctx, calls, t } = mockCtx();
    paintStroke(ctx, 100, 50, 500, { c: 2, w: 1, p: [0, 0, 1000, 500] });
    expect(t.strokeStyle).toBe(DRAW_COLOURS[2]);
    expect(t.lineWidth).toBe(DRAW_WIDTHS[1] / 2);
    expect(t.lineCap).toBe("round");
    expect(calls.find((c) => c.fn === "moveTo")?.args).toEqual([100, 50]);
    expect(calls.find((c) => c.fn === "lineTo")?.args).toEqual([600, 300]);
  });

  it("paints the eraser in the paper's colour, wider", () => {
    const { ctx, t } = mockCtx();
    paintStroke(ctx, 0, 0, 1000, { c: -1, w: 0, p: [10, 10, 20, 20] });
    expect(t.strokeStyle).toBe(DRAW_PAPER);
    expect(t.lineWidth).toBe(ERASER_WIDTH);
  });

  it("draws a single point as a dot", () => {
    const { ctx, calls } = mockCtx();
    paintStroke(ctx, 0, 0, 1000, { c: 0, w: 0, p: [500, 500] });
    expect(calls.some((c) => c.fn === "arc")).toBe(true);
    expect(calls.some((c) => c.fn === "stroke")).toBe(false);
  });

  it("lays white paper under every stroke, clipped to the square", () => {
    const { ctx, calls } = mockCtx();
    paintStrokes(ctx, 10, 10, 200, [
      { c: 0, w: 0, p: [0, 0, 10, 10] },
      { c: 1, w: 1, p: [5, 5, 50, 50] },
    ]);
    const first = calls.findIndex((c) => c.fn === "fillRect");
    expect(calls[first].args).toEqual([10, 10, 200, 200]);
    expect(calls[first].style).toBe(DRAW_PAPER);
    expect(calls.filter((c) => c.fn === "stroke")).toHaveLength(2);
    expect(calls.some((c) => c.fn === "clip")).toBe(true);
  });
});

describe("cutting a live stroke", () => {
  it("sends a long stroke in joined pieces under the room's limits", () => {
    const p: number[] = [];
    for (let i = 0; i < 400; i++) p.push(i % 1000, (i * 7) % 1000);
    const l: LiveStroke = { c: 3, w: 0, p, sent: 0, started: false };
    const pieces = cutPieces(l);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.length).toBeLessThanOrEqual(STROKES_MAX);
    expect(pieces[0].j).toBeUndefined();
    for (const s of pieces.slice(1)) expect(s.j).toBe(1);
    for (const s of pieces) {
      expect(s.p.length).toBeLessThanOrEqual(Math.min(PIECE_MAX, STROKE_POINTS_MAX * 2));
      expect(s.p.length % 2).toBe(0);
      // Each piece goes as its own message.
      expect(JSON.stringify({ t: "g-act", st: "draw", a: { k: "strokes", s: [s] } }).length).toBeLessThan(MAX_MESSAGE_BYTES);
    }
    // The pieces join: each starts where the one before ended.
    for (let i = 1; i < pieces.length; i++) expect(pieces[i].p.slice(0, 2)).toEqual(pieces[i - 1].p.slice(-2));
    expect(l.sent).toBe(p.length);
    expect(cutPieces(l)).toEqual([]);
  });

  it("carries on a stroke in the next batch from its last sent point", () => {
    const l: LiveStroke = { c: 0, w: 1, p: [1, 1, 2, 2], sent: 0, started: false };
    const a = cutPieces(l);
    expect(a).toEqual([{ c: 0, w: 1, p: [1, 1, 2, 2] }]);
    l.p.push(3, 3, 4, 4);
    expect(cutPieces(l)).toEqual([{ c: 0, w: 1, p: [2, 2, 3, 3, 4, 4], j: 1 }]);
  });
});

describe("the leaderboard", () => {
  it("orders by points, ties by name, and ties share a rank", () => {
    const names = new Map([
      ["a", "Cy"],
      ["b", "Ada"],
      ["c", "Bo"],
      ["d", "Dee"],
    ]);
    const rows = leaderboard({ players: ["a", "b", "c", "d"], scores: { a: 90, b: 90, c: 120 }, got: ["a"], drawer: "d" }, names);
    expect(rows.map((r) => [r.name, r.rank, r.points])).toEqual([
      ["Bo", 1, 120],
      ["Ada", 2, 90],
      ["Cy", 2, 90],
      ["Dee", 4, 0],
    ]);
    expect(rows.find((r) => r.id === "a")!.got).toBe(true);
    expect(rows.find((r) => r.id === "d")!.drawer).toBe(true);
  });

  it("says who draws, and the time left", () => {
    const names = new Map([["s", "Sam"]]);
    expect(drawerLine({ phase: "drawing", drawer: "s" }, names, "me")).toBe("Sam is drawing");
    expect(drawerLine({ phase: "choosing", drawer: "me" }, names, "me")).toBe("You are picking a word");
    expect(timeLeft({ phase: "drawing", deadline: 40_000 }, 0)).toEqual({ secs: 40, gone: 0.5 });
    expect(stageLine(1, "drawing").line).toBe("Another letter at three-quarter time");
  });
});

describe("the corner's screen", () => {
  const seats = [
    { kind: "person" as const, id: "a", name: "Ada" },
    { kind: "person" as const, id: "b", name: "Bo" },
    { kind: "person" as const, id: "c", name: "Cy" },
    { kind: "person" as const, id: "d", name: "Dee" },
  ];
  const game = (g: Partial<DrawView>): DrawView => ({
    phase: "drawing",
    drawer: "a",
    round: 2,
    rounds: 8,
    players: ["a", "b", "c", "d"],
    waiting: [],
    scores: { a: 25, b: 80 },
    blanks: "_ _ p _ _",
    word: null,
    choices: null,
    got: ["b"],
    deadline: 0,
    roundPoints: null,
    ...g,
  });
  const view = (v: Partial<StationView>): StationView => ({ st: "draw", phase: "playing", seats, game: null, notice: null, pads: [], opts: {}, ...v });
  const strokes: Stroke[] = [{ c: 0, w: 0, p: [10, 10, 200, 300] }];

  it.each([
    ["idle", null],
    ["idle view", view({ phase: "idle", seats: [] })],
    ["lobby", view({ phase: "lobby", seats: seats.slice(0, 1) })],
    ["choosing", view({ game: game({ phase: "choosing", blanks: "" }) })],
    ["drawing", view({ game: game({}) })],
    ["reveal", view({ game: game({ phase: "reveal", word: "apple", blanks: "a p p l e", roundPoints: { b: 80, a: 25 } }) })],
    ["over", view({ phase: "over", game: game({ phase: "over", word: "apple" }) })],
  ])("paints %s without throwing", (_name, v) => {
    const { ctx, calls } = mockCtx();
    expect(() => paintDraw(ctx, 1280, 720, v as StationView | null, strokes)).not.toThrow();
    expect(calls.some((c) => c.fn === "fillText")).toBe(true);
  });

  it("never paints the word while drawing, even from the drawer's view", () => {
    const { ctx, calls } = mockCtx();
    paintDraw(ctx, 1280, 720, view({ game: game({ word: "apple" }) }), strokes);
    expect(calls.filter((c) => c.fn === "fillText").some((c) => String(c.args[0]).includes("apple"))).toBe(false);
  });
});
