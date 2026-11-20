import { describe, expect, it } from "vitest";
import { applyOps, emptyDoc } from "../../../shared/design/ops";
import { AGENT_COLORS, agentColor, cursorOpacity, cursorTarget, drift, easeInOut, glideMs, glidePoint, revealPlan, screenOf, workingFrames } from "../agents";

describe("agents in the file", () => {
  it("gives each agent a stable colour from the palette", () => {
    expect(agentColor("agent-mira")).toBe(agentColor("agent-mira"));
    expect(AGENT_COLORS).toContain(agentColor("agent-kai") as (typeof AGENT_COLORS)[number]);
    const used = new Set(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map((x) => agentColor(`agent-${x}`)));
    expect(used.size).toBeGreaterThan(3);
    expect(AGENT_COLORS).not.toContain("#5b4bff");
  });

  it("aims at the top-left of a section, or the middle of a small layer", () => {
    expect(cursorTarget([{ x: 0, y: 100, w: 393, h: 300 }])).toEqual({ x: 28, y: 124 });
    expect(cursorTarget([{ x: 10, y: 10, w: 40, h: 20 }])).toEqual({ x: 30, y: 20 });
    expect(cursorTarget([{ x: 0, y: 0, w: 50, h: 50 }, { x: 300, y: 0, w: 50, h: 50 }])).toEqual({ x: 28, y: 7.5 });
    expect(cursorTarget([])).toBeNull();
  });

  it("glides eased on a curve, and jumps with reduced motion", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5);
    const a = { x: 0, y: 0 };
    const b = { x: 100, y: 0 };
    expect(glidePoint(a, b, 0, false)).toEqual(a);
    expect(glidePoint(a, b, 1, false)).toEqual(b);
    const mid = glidePoint(a, b, 0.5, false);
    expect(mid.x).toBeCloseTo(50);
    expect(Math.abs(mid.y)).toBeGreaterThan(5);
    expect(glidePoint(a, b, 0.2, true)).toEqual(b);
    expect(drift(1234, 1, true)).toEqual({ x: 0, y: 0 });
    expect(glideMs(0)).toBe(350);
    expect(glideMs(5000)).toBe(700);
  });

  it("fades a cursor out six seconds after the last event", () => {
    expect(cursorOpacity(1000)).toBe(1);
    expect(cursorOpacity(5500)).toBeCloseTo(0.5);
    expect(cursorOpacity(7000)).toBe(0);
  });

  it("reveals new sections first, then what is inside them, within the cap", () => {
    const doc = applyOps(emptyDoc(), [
      { op: "create", parent: "page-1", node: { id: "screen", type: "frame" } },
      {
        op: "create",
        parent: "screen",
        node: { id: "hero", type: "frame", children: [{ id: "title", type: "text", text: "Hi" }, { id: "cta", type: "frame", children: [{ id: "label", type: "text", text: "Go" }] }] },
      },
      { op: "create", parent: "screen", node: { id: "cards", type: "frame", children: [{ id: "c1", type: "rect" }] } },
    ]).doc;
    const plan = revealPlan(doc, ["label", "c1", "cards", "title", "hero", "cta"]);
    expect(plan.map((s) => s.id)).toEqual(["hero", "cards", "title", "cta", "c1", "label"]);
    expect(plan[0].at).toBe(0);
    expect(plan[1].at).toBeGreaterThan(0);
    const many = Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, type: "rect" as const }));
    const big = applyOps(emptyDoc(), [{ op: "create", parent: "page-1", node: { id: "f", type: "frame", children: many } }]).doc;
    const capped = revealPlan(big, ["f", ...many.map((m) => m.id)]);
    expect(capped.at(-1)!.at).toBeLessThanOrEqual(2200);
    expect(revealPlan(doc, ["title", "cta"])).toEqual([]);
  });

  it("finds the screens agents are working on", () => {
    const doc = applyOps(emptyDoc(), [
      { op: "create", parent: "page-1", node: { id: "a", type: "frame", name: "Pricing", children: [{ id: "x", type: "rect" }] } },
      { op: "create", parent: "page-1", node: { id: "b", type: "frame", name: "Checkout" } },
    ]).doc;
    expect(screenOf(doc, "x")).toBe("a");
    const now = 10_000;
    const w = workingFrames(doc, { a: { agentId: "mira", at: now - 1000 }, b: { agentId: "kai", at: now - 9000 } }, { nova: { text: "Nova is tidying the checkout", at: now - 500 } }, now);
    expect(w.get("a")).toBe("mira");
    expect(w.get("b")).toBe("nova");
  });
});

describe("canvas", () => {
  it("keeps the dot grid between 12 and 48 px and shows the page's own colour", async () => {
    const { gridSpacing, canvasColor } = await import("../camera");
    for (const z of [0.02, 0.1, 0.5, 1, 3, 20]) {
      const s = gridSpacing(z);
      expect(s).toBeGreaterThanOrEqual(12);
      expect(s).toBeLessThanOrEqual(48);
    }
    expect(gridSpacing(1)).toBe(20);
    expect(canvasColor("#eceff3")).toBe("#eceff3");
    expect(canvasColor("#101828ff")).toBe("#101828");
    expect(canvasColor(undefined)).toBeNull();
  });
});

describe("demo builds", () => {
  it("every section of every demo screen applies, and each screen fills in several batches", async () => {
    const { buildSteps, newScreen } = await import("../demoBuild");
    const { problems } = await import("../../../shared/design/ops");
    for (const desktop of [false, true])
      for (const kind of ["pricing", "profile"] as const) {
        let doc = applyOps(emptyDoc(), [{ op: "create", parent: "page-1", node: newScreen("s", "New", 0, desktop) }]).doc;
        const steps = buildSteps(kind, desktop, "s");
        expect(steps.length).toBeGreaterThanOrEqual(4);
        for (const st of steps) doc = applyOps(doc, st.ops).doc;
        expect(problems(doc)).toEqual([]);
        expect(Object.keys(doc.nodes).length).toBeGreaterThan(15);
      }
  });
});
