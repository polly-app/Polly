import { describe, expect, it } from "vitest";
import { bindBoard, type BoardCanvas, type BoardColours, type BoardCtx, drawBoard, wrapText } from "../boardCanvas";
import { boardColumns, boardKey, boardView, type BoardView } from "../boardRows";
import { task, team } from "./fixtures";

const COLOURS: BoardColours = { background: "bg", panel: "panel", card: "card", text: "fg", dim: "dim", todo: "todo", doing: "doing", done: "done", blocked: "blocked", alert: "alert" };

/** A fake canvas whose context records the text drawn; every character is 10 wide. */
function fakeCanvas(hasContext = true) {
  const texts: string[] = [];
  let clears = 0;
  const ctx: BoardCtx = {
    fillStyle: "",
    font: "",
    textAlign: "left",
    textBaseline: "middle",
    fillRect(x, y, w) {
      if (x === 0 && y === 0 && w > 1000) clears += 1;
    },
    fillText: (text) => void texts.push(text),
    measureText: (text) => ({ width: text.length * 10 }),
  };
  const canvas: BoardCanvas = { width: 0, height: 0, getContext: () => (hasContext ? ctx : null) };
  return { canvas, ctx, texts, clears: () => clears };
}

describe("board rows", () => {
  it("sorts tasks into three columns, with blocked under Doing", () => {
    const tasks = [task("a"), task("b", { status: "doing", ownerId: "a2" }), task("c", { status: "blocked" }), task("d", { status: "done" })];
    const columns = boardColumns(team(), tasks);
    expect(columns.map((c) => [c.label, c.cards.map((k) => k.id)])).toEqual([
      ["To do", ["a"]],
      ["Doing", ["b", "c"]],
      ["Done", ["d"]],
    ]);
    expect(columns[1].cards[0].owner).toBe("Nia");
    expect(boardView(team(), tasks).progress).toBe("1 of 4 done");
    expect(boardView(team(), []).progress).toBe("");
  });

  it("has a key that changes only when the board would look different", () => {
    const base = boardView(team(), [task("a")]);
    expect(boardKey(boardView(team(), [task("a", { updatedAt: 99, result: "long text" })]))).toBe(boardKey(base));
    expect(boardKey(boardView(team(), [task("a", { status: "done" })]))).not.toBe(boardKey(base));
    expect(boardKey(boardView(team({ status: "needs_you" }), [task("a")]))).not.toBe(boardKey(base));
  });
});

describe("board canvas", () => {
  it("wraps text to the width and marks a cut", () => {
    const { ctx } = fakeCanvas();
    expect(wrapText(ctx, "one two three", 80, 2)).toEqual(["one two", "three"]);
    const cut = wrapText(ctx, "alpha beta gamma delta epsilon", 100, 2);
    expect(cut).toHaveLength(2);
    expect(cut[1].endsWith("…")).toBe(true);
    expect(wrapText(ctx, "", 100, 2)).toEqual([]);
  });

  it("draws the team, the goal, the progress, the columns and every card with its owner", () => {
    const { ctx, texts } = fakeCanvas();
    drawBoard(ctx, boardView(team({ status: "needs_you" }), [task("a"), task("b", { status: "blocked", ownerId: "a2" })]), COLOURS);
    for (const text of ["Blue Team", "Do the thing", "Needs you", "0 of 2 done", "To do", "Doing", "Done", "Task a", "Theo", "Task b", "Nia · blocked", "Nothing"]) expect(texts).toContain(text);
  });

  it("says how many cards did not fit", () => {
    const { ctx, texts } = fakeCanvas();
    drawBoard(ctx, boardView(team(), Array.from({ length: 30 }, (_, i) => task(`t${String(i).padStart(2, "0")}`))), COLOURS);
    const more = texts.find((t) => /^\+\d+ more$/.test(t));
    expect(more).toBeDefined();
    const shown = texts.filter((t) => t.startsWith("Task t")).length;
    expect(shown + Number(/\d+/.exec(more!)![0])).toBe(30);
  });

  it("draws on mount and on a change of the board only, never otherwise", () => {
    let view: BoardView | null = boardView(team(), [task("a")]);
    const listeners = new Set<() => void>();
    const { canvas, clears } = fakeCanvas();
    let draws = 0;
    const off = bindBoard({ canvas, colours: COLOURS, onDraw: () => void draws++, source: { get: () => view, subscribe: (l) => (listeners.add(l), () => void listeners.delete(l)) } });
    expect([draws, clears()]).toEqual([1, 1]);
    listeners.forEach((l) => l()); // the store changed elsewhere
    expect(draws).toBe(1);
    view = boardView(team(), [task("a", { status: "done" })]);
    listeners.forEach((l) => l());
    expect(draws).toBe(2);
    view = null; // the team was dismissed: the last picture stays until the board unmounts
    listeners.forEach((l) => l());
    expect(draws).toBe(2);
    off();
    expect(listeners.size).toBe(0);
  });

  it("leaves a canvas without a 2D context alone", () => {
    const { canvas } = fakeCanvas(false);
    let draws = 0;
    bindBoard({ canvas, colours: COLOURS, onDraw: () => void draws++, source: { get: () => boardView(team(), []), subscribe: () => () => undefined } })();
    expect(draws).toBe(0);
  });
});
