import { describe, expect, it } from "vitest";
import { type AgentSpec, DEMO_ROSTER, rosterStore, type RosterSource } from "../roster";
import { bindScreen, type Ctx2D, drawScreen, type ScreenCanvas, type ScreenColours } from "../wallScreenCanvas";
import { screenRows } from "../screenRows";

const COLOURS: ScreenColours = { background: "bg", text: "fg", busy: "busy", idle: "idle" };

/** A roster source that counts subscriptions. */
function fakeSource(initial: readonly AgentSpec[]) {
  let roster = initial;
  const listeners = new Set<() => void>();
  let subscribed = 0;
  const source: RosterSource = {
    get: () => roster,
    subscribe(l) {
      subscribed += 1;
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
  return {
    source,
    listeners,
    subscribed: () => subscribed,
    set(next: readonly AgentSpec[]) {
      roster = next;
      listeners.forEach((l) => l());
    },
  };
}

/** A fake canvas whose context records the text drawn. */
function fakeCanvas(hasContext = true) {
  const texts: string[] = [];
  let fills = 0;
  let clears = 0;
  const ctx: Ctx2D = {
    fillStyle: "",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    fillRect: () => {
      clears += 1;
    },
    fillText: (t) => {
      texts.push(t);
    },
    beginPath: () => {},
    arc: () => {},
    fill: () => {
      fills += 1;
    },
  };
  let contextCalls = 0;
  const canvas: ScreenCanvas = {
    width: 2048,
    height: 1024,
    getContext: () => {
      contextCalls += 1;
      return hasContext ? ctx : null;
    },
  };
  return { canvas, texts, clears: () => clears, fills: () => fills, contextCalls: () => contextCalls, reset: () => (texts.length = 0) };
}

const agents = (n: number): AgentSpec[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `a${i}`, name: `Agent${i}`, department: "support", harness: "kiro", status: i % 2 ? "busy" : "idle",
  }));

describe("Wall_Screen subscription", () => {
  it("subscribes once on mount, draws once, redraws once per roster change and unsubscribes", () => {
    const fake = fakeSource(agents(3));
    const screen = fakeCanvas();
    let textures = 0;
    const unbind = bindScreen({ canvas: screen.canvas, source: fake.source, colours: COLOURS, onDraw: () => (textures += 1) });
    expect(fake.subscribed()).toBe(1);
    expect(fake.listeners.size).toBe(1);
    expect(screen.clears()).toBe(1);
    expect(textures).toBe(1);

    fake.set(agents(4));
    expect(screen.clears()).toBe(2);
    fake.set(agents(2));
    expect(screen.clears()).toBe(3);
    expect(textures).toBe(3);
    expect(fake.subscribed()).toBe(1);

    unbind();
    expect(fake.listeners.size).toBe(0);
    fake.set(agents(5));
    expect(screen.clears()).toBe(3);
  });

  it("does not throw and draws nothing when the 2D context is null", () => {
    const fake = fakeSource(agents(2));
    const screen = fakeCanvas(false);
    let textures = 0;
    let unbind: () => void = () => {};
    expect(() => {
      unbind = bindScreen({ canvas: screen.canvas, source: fake.source, colours: COLOURS, onDraw: () => (textures += 1) });
      fake.set(agents(3));
    }).not.toThrow();
    expect(textures).toBe(0);
    expect(screen.clears()).toBe(0);
    unbind();
    expect(fake.listeners.size).toBe(0);
  });

  it("follows the real roster store: one redraw per change, none after unmount", () => {
    const screen = fakeCanvas();
    const before = rosterStore.get();
    const unbind = bindScreen({ canvas: screen.canvas, source: rosterStore, colours: COLOURS });
    expect(screen.clears()).toBe(1);
    const first = before[0];
    rosterStore.setStatus(first.id, first.status === "busy" ? "idle" : "busy");
    expect(screen.clears()).toBe(2);
    rosterStore.setStatus(first.id, first.status); // restore
    expect(screen.clears()).toBe(3);
    rosterStore.setStatus(first.id, first.status); // unchanged: no emit
    expect(screen.clears()).toBe(3);
    unbind();
    rosterStore.add();
    expect(screen.clears()).toBe(3);
    rosterStore.removeLast();
    expect(rosterStore.get()).toEqual(before);
    expect(DEMO_ROSTER).toHaveLength(8);
  });
});

describe("drawScreen", () => {
  const draw = (n: number) => {
    const screen = fakeCanvas();
    drawScreen(screen.canvas.getContext("2d")!, screenRows(agents(n)), COLOURS);
    return screen;
  };

  it("shows each agent's name, department and status, and a swatch per row", () => {
    const screen = draw(3);
    expect(screen.texts).toContain("Agent0");
    expect(screen.texts).toContain("Support");
    expect(screen.texts).toContain("Idle");
    expect(screen.texts).toContain("Busy");
    expect(screen.fills()).toBe(3);
  });

  it("shows '+N more' above 24 agents and 'No agents' for none", () => {
    expect(draw(24).texts.some((t) => t.includes("more"))).toBe(false);
    expect(draw(30).texts).toContain("+6 more");
    expect(draw(30).fills()).toBe(24);
    expect(draw(0).texts).toContain("No agents");
  });
});
