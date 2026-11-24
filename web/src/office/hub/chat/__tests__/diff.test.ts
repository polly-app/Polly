import { describe, expect, it } from "vitest";
import { diffOf, lineDiff } from "../render/diff";

describe("line diff", () => {
  it("marks kept, removed and added lines with their numbers", () => {
    expect(lineDiff("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { kind: "same", text: "a", oldNo: 1, newNo: 1 },
      { kind: "del", text: "b", oldNo: 2, newNo: null },
      { kind: "add", text: "B", oldNo: null, newNo: 2 },
      { kind: "same", text: "c", oldNo: 3, newNo: 3 },
      { kind: "add", text: "d", oldNo: null, newNo: 4 },
    ]);
  });

  it("shows a new file as all added", () => {
    const d = diffOf(null, "x\ny");
    expect(d.added).toBe(2);
    expect(d.removed).toBe(0);
    expect(d.hunks[0].lines.map((l) => l.kind)).toEqual(["add", "add"]);
  });

  it("keeps three lines of context and splits far-apart changes into hunks", () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    const after = before.replace("line 2\n", "line two\n").replace("line 25\n", "line twenty-five\n");
    const d = diffOf(before, after);
    expect(d.added).toBe(2);
    expect(d.removed).toBe(2);
    expect(d.hunks).toHaveLength(2);
    expect(d.hunks[0].lines[0].text).toBe("line 0");
    expect(d.hunks[1].lines.at(-1)?.text).toBe("line 28");
  });
});
