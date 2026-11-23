import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { along, flowMarks, frameMode, moveAlong, pulse, spinDegrees } from "../animations";
import { coerce, initialOverrides, resolve, setControl } from "../bindings";
import { createBuilder } from "../builder";
import { CANNED, chart, f35, f35Still, flow2d, pi } from "../canned";
import { ExplainLayer } from "../ExplainLayer";
import { baseScale, geometryFor } from "../geometry";
import { cleanLine, MAX_ANIMS, MAX_PARTS, MAX_STEP, SHAPES, type ControlLine, type PartLine } from "../guards";
import { bars, layoutFlow, niceMax, pie } from "../infoMath";
import { COLORS, materialCount, materialFor } from "../materials";
import { fitCamera, pinsFor } from "../pins";
import { createExplainFeature } from "../register";
import { drawCalls } from "../stats";
import { createExplainStore, stepMs } from "../store";

const part = (i = 1, over: Record<string, unknown> = {}) => ({ k: "part", id: `p${i}`, shape: "box", m: "blue", pos: [0, 0, 0], size: [1, 1, 1], step: 1, ...over });

describe("line guards", () => {
  it("accepts every kind the spec names, in the canned scenes", () => {
    const kinds = new Set<string>();
    for (const make of Object.values(CANNED)) for (const line of make()) {
      const out = cleanLine(line);
      expect(out, JSON.stringify(line)).not.toBeNull();
      kinds.add(out!.k);
    }
    for (const k of ["scene", "part", "label", "arrow", "anim", "step", "control", "chart", "icon", "table", "timeline", "flow"]) expect(kinds.has(k), k).toBe(true);
  });

  it("accepts every shape, with points where they are needed", () => {
    const extra: Record<string, unknown> = { tube: { points: [[0, 0, 0], [1, 1, 1]] }, lathe: { points: [[1, 0], [0.5, 1]] }, extrude: { points: [[0, 0], [1, 0], [0, 1]], depth: 2 } };
    for (const shape of SHAPES) expect(cleanLine(part(1, { shape, ...(extra[shape] as object) }))?.k).toBe("part");
  });

  it("drops bad lines", () => {
    const bad = [
      null, "x", [], {}, { k: "script" }, { k: "html" }, part(1, { shape: "mesh" }), part(1, { id: "a b" }), part(1, { shape: "tube" }),
      part(1, { shape: "extrude", points: [[0, 0], [1, 1]] }), { k: "label", part: "p1" }, { k: "arrow", from: [0, 0], to: [1, 1, 1] },
      { k: "anim", type: "teleport", part: "p1" }, { k: "anim", type: "spin" }, { k: "anim", type: "move-along", part: "p1", path: [[0, 0, 0]] },
      { k: "step", n: 0, say: "x" }, { k: "step", n: 1, say: "" }, { k: "control", id: "c", type: "slider", min: 1, max: 1, bind: { part: "p1", prop: "rot.x" } },
      { k: "control", id: "c", type: "slider", min: 0, max: 1, bind: { part: "p1", prop: "onclick" } }, { k: "chart", type: "radar", data: [["a", 1]] },
      { k: "chart", type: "bar", data: [["a", "x"]] }, { k: "chart", type: "pie", data: [["a", -1]] }, { k: "icon", name: "skull" }, { k: "table", head: [], rows: [["1"]] },
    ];
    for (const b of bad) expect(cleanLine(b), JSON.stringify(b)).toBeNull();
  });

  it("clamps numbers, falls back on a bad material and cuts text", () => {
    const p = cleanLine(part(1, { pos: [1e9, -1e9, 0], size: [0, 1e6, 1], rot: [9999, 0, 0], m: "hotpink", step: 999 })) as PartLine;
    expect(p.pos).toEqual([50, -50, 0]);
    expect(p.size).toEqual([0.01, 50, 1]);
    expect(p.rot[0]).toBe(360);
    expect(p.m).toBe("grey");
    expect(p.step).toBe(MAX_STEP);
    expect(cleanLine(part(1, { pos: [0, 0, Number.NaN] }))).toMatchObject({ pos: [0, 0, 0] });
    expect((cleanLine({ k: "label", part: "p1", text: "x".repeat(500), step: 1 }) as { text: string }).text).toHaveLength(40);
    expect(cleanLine({ k: "anim", type: "spin", part: "p1", speed: 1e9 })).toMatchObject({ speed: 20 });
    expect(cleanLine({ k: "anim", type: "flow", path: [[0, 0, 0], [1, 1, 1]], count: 9999 })).toMatchObject({ count: 60 });
    expect(cleanLine({ k: "anim", type: "pulse", part: "p1", min: 3, max: 1 })).toMatchObject({ min: 1, max: 3 });
  });

  it("guards chart, table, timeline and flow data", () => {
    const c = cleanLine({ k: "chart", type: "bar", data: [["a", 1], ["b", "x"], ["c"], ["d", true], ["e", Infinity], ...Array.from({ length: 40 }, () => ["z", 1])] }) as { data: unknown[][] };
    expect(c.data).toHaveLength(24);
    expect(c.data[0]).toEqual(["a", 1]);
    const t = cleanLine({ k: "table", head: "abcdefghij".split(""), rows: Array.from({ length: 50 }, () => Array(20).fill("x")) }) as { head: string[]; rows: string[][] };
    expect(t.head).toHaveLength(6);
    expect(t.rows).toHaveLength(20);
    expect(t.rows.every((r) => r.length === 6)).toBe(true);
    const f = cleanLine({ k: "flow", nodes: [{ id: "a", text: "A" }, { id: "b" }], edges: [["a", "b"], ["a", "nope"], ["a"]] }) as { edges: string[][] };
    expect(f.edges).toEqual([["a", "b"]]);
  });
});

describe("the builder", () => {
  it("turns canned lines into a scene part by part", () => {
    const b = createBuilder();
    const seen: number[] = [];
    for (const line of f35()) {
      b.feed(line);
      seen.push(b.scene.parts.length);
    }
    expect(seen).toEqual([...seen].sort((x, y) => x - y)); // parts only ever arrive
    expect(b.scene.parts.length).toBeGreaterThan(10);
    expect(b.scene.title).toBe("F-35B lift");
    expect(b.scene.anims.map((a) => a.type)).toEqual(["spin", "flow", "pulse", "flow"]);
    expect(b.scene.maxStep).toBe(4);
    expect(b.scene.says.get(2)).toMatch(/fan/);
    expect(b.scene.controls.map((c) => c.id)).toEqual(["angle", "fanvis"]);
  });

  it("takes text lines, drops bad JSON and duplicates, and counts them", () => {
    const b = createBuilder();
    expect(b.feed(JSON.stringify(part()))).toBe("ok");
    expect(b.feed("{not json")).toBe("dropped");
    expect(b.feed(part())).toBe("dropped");
    expect(b.feed({ k: "evil" })).toBe("dropped");
    expect(b.scene.parts).toHaveLength(1);
    expect(b.scene.dropped).toBe(3);
  });

  it("holds 600 parts and 20 animations and says it was cut", () => {
    const b = createBuilder();
    for (let i = 0; i < 700; i++) b.feed(part(i));
    expect(b.scene.parts).toHaveLength(MAX_PARTS);
    expect(b.scene.cut).toBe("parts");
    const a = createBuilder();
    a.feed(part());
    for (let i = 0; i < 30; i++) a.feed({ k: "anim", type: "spin", part: "p1" });
    expect(a.scene.anims).toHaveLength(MAX_ANIMS);
    expect(a.scene.cut).toBe("animations");
  });

  it("keeps the first cut reason and bumps the version on every line", () => {
    const b = createBuilder();
    const v = b.version;
    b.feed(part());
    b.cutAs("time");
    b.cutAs("parts");
    expect(b.scene.cut).toBe("time");
    expect(b.version).toBeGreaterThan(v + 1);
  });
});

describe("the card's store", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const build = (store: ReturnType<typeof createExplainStore>, id: string, lines: unknown[], speak = true) => {
    store.handle({ type: "companion.explain.start", id });
    for (const line of lines) store.handle({ type: "companion.explain.line", id, line });
    store.handle({ type: "companion.explain.done", id, cut: null, dropped: 0 });
    if (speak) store.handle({ type: "companion.explain.speak", id });
  };

  it("shows the first build as it streams", () => {
    const s = createExplainStore();
    s.handle({ type: "companion.explain.start", id: "b1" });
    expect(s.get().open && s.get().building).toBe(true);
    s.handle({ type: "companion.explain.line", id: "b1", line: part() });
    expect(s.get().card!.builder.scene.parts).toHaveLength(1);
  });

  it("reveals the steps in order, each for as long as its line takes", () => {
    const s = createExplainStore();
    build(s, "b1", f35());
    expect(s.get().shown).toBe(1);
    const order = [1];
    for (let step = 1; step < 4; step++) {
      vi.advanceTimersByTime(stepMs(s.get().card!.builder.scene.says.get(step)!) - 1);
      expect(s.get().shown).toBe(step);
      vi.advanceTimersByTime(1);
      order.push(s.get().shown);
    }
    expect(order).toEqual([1, 2, 3, 4]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("holds later steps until the voice starts, and Back and Next step by hand", () => {
    const s = createExplainStore();
    build(s, "b1", f35(), false);
    vi.advanceTimersByTime(60000);
    expect(s.get().shown).toBe(1);
    s.goStep(3);
    expect(s.get().shown).toBe(3);
    s.goStep(99);
    expect(s.get().shown).toBe(4);
    s.goStep(-4);
    expect(s.get().shown).toBe(1);
  });

  it("step times are 0.4 s a word between 1.5 and 12 s", () => {
    expect(stepMs("Hi.")).toBe(1500);
    expect(stepMs("one two three four five six seven eight")).toBe(3200);
    expect(stepMs("word ".repeat(100))).toBe(12000);
  });

  it("on a retry the old card stays until the new one is done", () => {
    const s = createExplainStore();
    build(s, "b1", f35());
    const old = s.get().card;
    s.handle({ type: "companion.explain.start", id: "b2", direction: "exploded" });
    s.handle({ type: "companion.explain.line", id: "b2", line: { k: "scene", title: "Exploded", kind: "3d" } });
    s.handle({ type: "companion.explain.line", id: "b2", line: part(1) });
    expect(s.get().card).toBe(old);
    expect(s.get().building).toBe(true);
    expect(s.get().card!.builder.scene.title).toBe("F-35B lift");
    s.handle({ type: "companion.explain.done", id: "b2", cut: null });
    expect(s.get().card).not.toBe(old);
    expect(s.get().card!.builder.scene.title).toBe("Exploded");
    expect(s.get().building).toBe(false);
  });

  it("a failed retry leaves the old card and says so; a cancelled one waits for the next", () => {
    const s = createExplainStore();
    build(s, "b1", f35());
    const old = s.get().card;
    s.handle({ type: "companion.explain.start", id: "b2" });
    s.handle({ type: "companion.explain.error", id: "b2" });
    expect(s.get().card).toBe(old);
    expect(s.get().note).toMatch(/old one stays/);
    s.handle({ type: "companion.explain.start", id: "b3" });
    s.handle({ type: "companion.explain.cancel", id: "b3" });
    s.handle({ type: "companion.explain.line", id: "b3", line: part() }); // a late line of the cancelled build
    expect(s.get().card).toBe(old);
  });

  it("a failed first build says so for a few seconds, then closes", () => {
    const s = createExplainStore();
    s.handle({ type: "companion.explain.start", id: "b1" });
    s.handle({ type: "companion.explain.error", id: "b1", message: "I could not build that." });
    expect(s.get().open).toBe(true);
    expect(s.get().card).toBeNull();
    expect(s.get().note).toBe("I could not build that.");
    vi.advanceTimersByTime(7000);
    expect(s.get().open).toBe(false);
  });

  it("ignores lines of another build", () => {
    const s = createExplainStore();
    s.handle({ type: "companion.explain.start", id: "b2" });
    s.handle({ type: "companion.explain.line", id: "b1", line: part() });
    expect(s.get().card!.builder.scene.parts).toHaveLength(0);
  });

  it("says when a build was cut at a limit", () => {
    const s = createExplainStore();
    build(s, "b1", [part()]);
    s.handle({ type: "companion.explain.start", id: "b2" });
    s.handle({ type: "companion.explain.line", id: "b2", line: part() });
    s.handle({ type: "companion.explain.done", id: "b2", cut: "time" });
    expect(s.get().note).toMatch(/90 seconds/);
  });

  it("close stops the timers and empties the card", () => {
    const s = createExplainStore();
    build(s, "b1", f35());
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    s.close();
    expect(vi.getTimerCount()).toBe(0);
    expect(s.get()).toMatchObject({ open: false, card: null });
    s.handle({ type: "companion.explain.line", id: "b1", line: part() });
    expect(s.get().open).toBe(false);
  });

  it("Esc closes it, from a key, the app's esc and a cancelled turn", () => {
    let onKey: ((e: { key: string }) => void) | undefined;
    vi.stubGlobal("addEventListener", (t: string, f: (e: { key: string }) => void) => t === "keydown" && (onKey = f));
    vi.stubGlobal("removeEventListener", () => undefined);
    const s = createExplainStore();
    let app: ((m: { type: string; [k: string]: unknown }) => void) | undefined;
    const stop = createExplainFeature(s).start!({ dispatch: () => undefined, send: () => undefined, subscribe: (l) => ((app = l), () => undefined) });
    build(s, "b1", [part()]);
    onKey!({ key: "Enter" });
    expect(s.get().open).toBe(true);
    onKey!({ key: "Escape" });
    expect(s.get().open).toBe(false);
    build(s, "b2", [part()]);
    app!({ type: "companion.explain.esc" });
    expect(s.get().open).toBe(false);
    build(s, "b3", [part()]);
    app!({ type: "companion.ptt", action: "cancel" });
    expect(s.get().open).toBe(false);
    (stop as () => void)();
    vi.unstubAllGlobals();
  });

  it("asks the app to listen for Esc only while a card is open", () => {
    vi.stubGlobal("addEventListener", () => undefined);
    vi.stubGlobal("removeEventListener", () => undefined);
    const s = createExplainStore();
    const sent: string[] = [];
    const stop = createExplainFeature(s).start!({ dispatch: () => undefined, send: (m) => void sent.push(m.type), subscribe: () => () => undefined });
    expect(sent).toEqual([]);
    build(s, "b1", [part()]);
    s.close();
    expect(sent).toEqual(["companion.explain.watch", "companion.explain.unwatch"]);
    build(s, "b2", [part()]);
    (stop as () => void)(); // the overlay closes with a card open: the app stops listening
    expect(sent.slice(2)).toEqual(["companion.explain.watch", "companion.explain.unwatch"]);
    vi.unstubAllGlobals();
  });

  it("mounts nothing while closed and a card while open", () => {
    const s = createExplainStore();
    expect(renderToString(createElement(ExplainLayer, { store: s }))).toBe("");
    build(s, "b1", chart());
    const html = renderToString(createElement(ExplainLayer, { store: s }));
    expect(html).toContain("cp-ex-card");
    expect(html).toContain("data-hit");
    expect(html).not.toContain("<canvas");
    s.close();
    expect(renderToString(createElement(ExplainLayer, { store: s }))).toBe("");
  });

  it("drag moves the card and flags the drag", () => {
    const s = createExplainStore();
    build(s, "b1", [part()]);
    s.setDragging(true);
    s.moveTo(-40, 25);
    expect(s.get()).toMatchObject({ dragging: true, at: { x: -40, y: 25 } });
  });
});

describe("controls", () => {
  const scene = () => {
    const b = createBuilder();
    f35().forEach((l) => b.feed(l));
    return b.scene;
  };
  const control = (id: string) => scene().controls.find((c) => c.id === id)!;

  it("a slider sets a rotation, a toggle shows and hides a group, a choice swaps a colour", () => {
    const s = scene();
    const nozzle = s.parts.find((p) => p.id === "nozzle")!;
    let ov = initialOverrides(s.controls);
    expect(resolve(nozzle, ov.get("nozzle")).rot[0]).toBe(90);
    ov = setControl(ov, control("angle"), 0);
    expect(resolve(nozzle, ov.get("nozzle")).rot[0]).toBe(0);
    ov = setControl(ov, control("fanvis"), false);
    expect(["fan", "duct"].map((id) => resolve(s.parts.find((p) => p.id === id)!, ov.get(id)).visible)).toEqual([false, false]);
    const tint: ControlLine = { k: "control", id: "t", type: "choice", label: "Tint", bind: { parts: ["nozzle"], prop: "color" }, options: [{ label: "Lime", value: "lime" }], value: "lime" };
    ov = setControl(ov, tint, "lime");
    expect(resolve(nozzle, ov.get("nozzle")).color).toBe("lime");
  });

  it("coerces to the property's type and refuses what does not fit", () => {
    expect(coerce("rot.x", 9999)).toBe(360);
    expect(coerce("pos.y", -999)).toBe(-50);
    expect(coerce("scale", 0)).toBe(0.05);
    expect(coerce("visible", 0)).toBe(false);
    expect(coerce("visible", "false")).toBe(false);
    expect(coerce("color", "hotpink")).toBeNull();
    expect(coerce("color", "lime")).toBe("lime");
    expect(coerce("rot.x", "abc")).toBeNull();
    const c = control("angle");
    expect(setControl(new Map(), c, "abc")).toEqual(new Map());
  });

  it("a control on a part that does not exist does nothing at the start", () => {
    const c: ControlLine = { k: "control", id: "x", type: "slider", label: "x", min: 0, max: 1, value: 0.5, bind: { parts: ["ghost"], prop: "scale" } };
    expect(initialOverrides([c], () => false).size).toBe(0);
  });
});

describe("animations", () => {
  it("spin turns speed radians a second", () => {
    expect(spinDegrees(Math.PI, 1)).toBeCloseTo(180);
    expect(spinDegrees(-2, 0)).toBeCloseTo(0);
  });

  it("move-along follows the path by length, wraps when it loops and stops at the end when it does not", () => {
    const path = [[0, 0, 0], [2, 0, 0], [2, 2, 0]];
    expect(along(path, 0.25, false)).toEqual([1, 0, 0]);
    expect(along(path, 0.75, false)).toEqual([2, 1, 0]);
    expect(along(path, 1.25, true)).toEqual([1, 0, 0]);
    expect(along(path, 5, false)).toEqual([2, 2, 0]);
    expect(along([[1, 1, 1], [1, 1, 1]], 0.5, true)).toEqual([1, 1, 1]);
    const a = cleanLine({ k: "anim", type: "move-along", part: "p1", path, duration: 4, loop: true });
    expect(a && a.k === "anim" && a.type === "move-along" && moveAlong(a, 1)).toEqual([1, 0, 0]);
  });

  it("pulse goes from min to max and back each period", () => {
    const a = cleanLine({ k: "anim", type: "pulse", part: "p1", min: 1, max: 2, period: 2 });
    if (!a || a.k !== "anim" || a.type !== "pulse") throw new Error("pulse");
    expect(pulse(a, 0)).toBeCloseTo(1);
    expect(pulse(a, 1)).toBeCloseTo(2);
    expect(pulse(a, 2)).toBeCloseTo(1);
  });

  it("flow spreads its marks along the path and moves them with time", () => {
    const a = cleanLine({ k: "anim", type: "flow", path: [[0, 0, 0], [4, 0, 0]], count: 4, speed: 1 });
    if (!a || a.k !== "anim" || a.type !== "flow") throw new Error("flow");
    const t0 = flowMarks(a, 0);
    expect(t0.map((p) => p[0])).toEqual([0, 1, 2, 3]);
    expect(flowMarks(a, 1).map((p) => p[0])).toEqual([1, 2, 3, 0]);
  });

  it("the frame loop is on only while something moves", () => {
    const s = createBuilder();
    f35().forEach((l) => s.feed(l));
    const anims = s.scene.anims;
    expect(frameMode({ anims, shown: 1, dragging: false, open: true })).toBe("demand"); // none has started
    expect(frameMode({ anims, shown: 2, dragging: false, open: true })).toBe("always");
    expect(frameMode({ anims: [], shown: 4, dragging: false, open: true })).toBe("demand");
    expect(frameMode({ anims: [], shown: 4, dragging: true, open: true })).toBe("always");
    expect(frameMode({ anims, shown: 4, dragging: true, open: false })).toBe("demand");
  });
});

describe("2D data", () => {
  it("bars scale to a round top and never go below zero", () => {
    expect(niceMax(120)).toBe(200);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(0)).toBe(1);
    const { bars: b, top } = bars([["a", 50], ["b", 100], ["c", -5]], 300, 100);
    expect(top).toBe(100);
    expect(b.map((x) => x.h)).toEqual([50, 100, 0]);
  });

  it("pie shares add to one, from the top", () => {
    const arcs = pie([["a", 1], ["b", 3]]);
    expect(arcs.map((a) => a.share)).toEqual([0.25, 0.75]);
    expect(arcs[1].to).toBeCloseTo(Math.PI * 2);
  });

  it("flow lays out in columns and survives a cycle", () => {
    const placed = layoutFlow(cleanLine(flow2d()[2]) as never);
    const level = (id: string) => placed.find((p) => p.id === id)!.level;
    expect([level("a"), level("b"), level("c"), level("d")]).toEqual([0, 1, 2, 3]);
    const cyc = layoutFlow({ nodes: [{ id: "a", text: "" }, { id: "b", text: "" }], edges: [["a", "b"], ["b", "a"]] });
    expect(cyc.every((p) => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100)).toBe(true);
  });
});

describe("the 3D scene as data", () => {
  const scene = (lines: unknown[]) => {
    const b = createBuilder();
    lines.forEach((l) => b.feed(l));
    return b.scene;
  };

  it("builds a geometry for every shape and shares one per shape", () => {
    const s = scene([...f35(), ...pi()]);
    for (const p of s.parts) expect(geometryFor(p).getAttribute("position").count).toBeGreaterThan(0);
    expect(geometryFor(s.parts[0])).toBe(geometryFor(s.parts[0]));
    expect(baseScale(s.parts[0])).toEqual(s.parts[0].size);
    const tube = cleanLine(part(1, { shape: "tube", points: [[0, 0, 0], [1, 1, 0], [2, 0, 0]], size: [0.2, 1, 1] })) as PartLine;
    expect(baseScale(tube)).toEqual([1, 1, 1]);
  });

  it("uses one shared material per colour, only from the brand", () => {
    expect(materialFor("blue")).toBe(materialFor("blue"));
    expect(materialFor("blue").transparent).toBe(false);
    expect(materialFor("blue").emissive.getHex()).toBe(0);
    expect(Object.keys(COLORS)).toHaveLength(8);
    expect(materialCount()).toBeLessThanOrEqual(8);
  });

  it("pins labels above their parts and numbers the arrows", () => {
    const s = scene(f35());
    const early = pinsFor(s, 1, new Map());
    expect(early.map((p) => p.text)).toEqual(["F-35B"]);
    const all = pinsFor(s, 4, new Map());
    expect(all.map((p) => p.n).filter(Boolean)).toEqual([1, 2]);
    expect(all.find((p) => p.text === "Lift fan")!.at[1]).toBeGreaterThan(0.1);
    const hidden = pinsFor(s, 4, initialOverrides(s.controls));
    expect(hidden.some((p) => p.text === "Lift fan")).toBe(true);
    const off = setControl(initialOverrides(s.controls), s.controls[1], false);
    expect(pinsFor(s, 4, off).some((p) => p.text === "Lift fan")).toBe(false);
  });

  it("frames the whole scene, whatever step is showing", () => {
    const { target, distance } = fitCamera(scene(f35()));
    expect(Math.abs(target[0])).toBeLessThan(1);
    expect(distance).toBeGreaterThan(3);
    expect(distance).toBeLessThanOrEqual(60);
    expect(fitCamera(scene([]))).toEqual({ target: [0, 0, 0], distance: 6 });
  });

  it("the F-35B with its animations adds only the animation meshes to the same scene without them", () => {
    const withAnims = scene(f35());
    const still = scene(f35Still());
    const flows = withAnims.anims.filter((a) => a.type === "flow").length;
    for (const shown of [1, 2, 3, 4]) {
      const a = drawCalls(withAnims, shown);
      const b = drawCalls(still, shown);
      expect(a - b).toBeLessThanOrEqual(flows);
    }
    expect(drawCalls(withAnims, 4)).toBeLessThan(200); // the #3d-performance indoor budget
    expect(drawCalls(withAnims, 4) - drawCalls(still, 4)).toBe(flows);
  });

  it("Pi builds with its walking dot and a table", () => {
    const s = scene(pi());
    expect(s.anims[0]).toMatchObject({ type: "move-along", part: "dot" });
    expect(s.cards.map((c) => c.k)).toEqual(["table", "timeline"]);
    expect(s.maxStep).toBe(4);
  });
});
