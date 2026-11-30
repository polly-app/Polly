import { afterEach, describe, expect, it, vi } from "vitest";
import { layoutLabels, leaderEnd, overlap, overlapping, slotBox, SLOTS } from "../kit/layout";
import { ticks } from "../kit/plot";
import { parseLesson } from "../lesson";
import { guardLoops, inScript, LESSON_POLICY, LESSON_SANDBOX, lessonDocument } from "../lessonDoc";
import { createExplainStore, ERROR_CLOSE_MS, setLessonLink, STEP_GRACE_MS } from "../store";

const LESSON = {
  title: "Lift",
  mode: "3d+2d",
  code: "kit.add(new THREE.Mesh());",
  steps: [
    { title: "One", say: "This is the wing." },
    { title: "Two", say: "Air speeds up over the top of it.", math: ["p + \\tfrac12 \\rho v^2"] },
    { say: "That makes lift.", code: { lang: "python", text: "print(1)", output: "1" } },
  ],
};

describe("parseLesson", () => {
  it("keeps a good lesson and numbers its steps", () => {
    const l = parseLesson(LESSON)!;
    expect(l.mode).toBe("3d+2d");
    expect(l.steps.map((s) => s.n)).toEqual([1, 2, 3]);
    expect(l.steps[1].math).toEqual(["p + \\tfrac12 \\rho v^2"]);
    expect(l.steps[2].code).toEqual({ lang: "python", text: "print(1)", output: "1" });
  });

  it("refuses a lesson with no title, no code or no spoken step", () => {
    expect(parseLesson({ ...LESSON, title: "" })).toBeNull();
    expect(parseLesson({ ...LESSON, code: "  " })).toBeNull();
    expect(parseLesson({ ...LESSON, steps: [{ title: "x" }] })).toBeNull();
    expect(parseLesson("nope")).toBeNull();
  });

  it("falls back to 3D for an unknown mode and caps the steps at ten", () => {
    const l = parseLesson({ ...LESSON, mode: "4d", steps: Array.from({ length: 14 }, (_, i) => ({ say: `Step ${i}` })) })!;
    expect(l.mode).toBe("3d");
    expect(l.steps).toHaveLength(10);
  });
});

describe("the frame document", () => {
  it("blocks the network and runs only what it carries", () => {
    const doc = lessonDocument({ mode: "3d", code: "kit.add(x)" }, "ls_1", "/*kit*/");
    expect(doc).toContain(`content="${LESSON_POLICY}"`);
    expect(LESSON_POLICY).toContain("default-src 'none'");
    expect(LESSON_POLICY).toContain("connect-src 'none'");
    expect(LESSON_POLICY).not.toMatch(/https?:|'self'|unsafe-eval/);
    expect(LESSON_SANDBOX).toBe("allow-scripts");
  });

  it("cannot be ended early by the code or the kit", () => {
    const doc = lessonDocument({ mode: "3d", code: 'const s = "</script><img src=x onerror=alert(1)>";' }, "ls_1", "var k='</SCRIPT>';");
    expect(doc.match(/<\/script>/gi)?.length).toBe(4);
    expect(inScript("a</script>b<!--c")).toBe("a<\\/script>b<\\!--c");
  });

  it("names the line where the code starts", () => {
    const doc = lessonDocument({ mode: "2d", code: "FIRST_LINE();" }, "ls_1", "kit();\nmore();");
    const line = Number(/data-code-line="(\d+)"/.exec(doc)![1]);
    expect(doc.split("\n")[line]).toBe("FIRST_LINE();");
  });
});

describe("label layout", () => {
  it("keeps chips apart and off their own points", () => {
    const labels = Array.from({ length: 8 }, (_, i) => ({ key: `l${i}`, at: { x: 300 + (i % 2) * 6, y: 200 + i * 4 }, w: 120, h: 24, priority: i }));
    const out = layoutLabels(labels, { w: 800, h: 500 });
    expect(out).toHaveLength(8);
    expect(overlapping(out)).toEqual([]);
    for (const o of out) {
      expect(o.box.x).toBeGreaterThanOrEqual(0);
      expect(o.box.y).toBeGreaterThanOrEqual(0);
      expect(o.box.x + o.box.w).toBeLessThanOrEqual(800);
      const own = o.at.x > o.box.x && o.at.x < o.box.x + o.box.w && o.at.y > o.box.y && o.at.y < o.box.y + o.box.h;
      expect(own).toBe(false);
    }
  });

  it("keeps last frame's spot while it is still clear (no jumping)", () => {
    const one = [{ key: "a", at: { x: 400, y: 250 }, w: 100, h: 24, priority: 1 }];
    const first = layoutLabels(one, { w: 800, h: 500 });
    const prev = new Map([["a", 5]]);
    const again = layoutLabels(one, { w: 800, h: 500 }, prev);
    expect(first[0].slot).toBe(0);
    expect(again[0].slot).toBe(5);
  });

  it("moves a chip in from the edge of the stage", () => {
    const out = layoutLabels([{ key: "a", at: { x: 795, y: 4 }, w: 140, h: 24, priority: 1 }], { w: 800, h: 500 });
    expect(out[0].box.x + out[0].box.w).toBeLessThanOrEqual(800);
    expect(out[0].box.y).toBeGreaterThanOrEqual(0);
  });

  it("skips labels whose point is not in view", () => {
    expect(layoutLabels([{ key: "a", at: null, w: 10, h: 10, priority: 1 }], { w: 100, h: 100 })).toEqual([]);
  });

  it("joins a leader line to the nearest edge of its chip", () => {
    expect(leaderEnd({ x: 0, y: 0 }, { x: 10, y: 10, w: 20, h: 10 })).toEqual({ x: 10, y: 10 });
    expect(overlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toBe(25);
    expect(slotBox({ x: 0, y: 0 }, 10, 10, SLOTS - 1).w).toBe(10);
  });
});

describe("plot ticks", () => {
  it("are round numbers across the range", () => {
    expect(ticks(0, 10, 5)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(ticks(-3, 3, 6)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    expect(ticks(0, 1, 4)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(ticks(5, 5)).toEqual([]);
  });
});

function fakeLink() {
  const l = { report: vi.fn(), narrate: vi.fn(), hush: vi.fn(), idle: true, audioIdle: () => l.idle };
  setLessonLink(l);
  return l;
}

describe("the lesson store", () => {
  afterEach(() => {
    vi.useRealTimers();
    setLessonLink(null);
  });

  it("opens with the title while the brain builds, then shows the lesson", () => {
    const s = createExplainStore();
    s.handle({ type: "companion.explain.start", title: "Lift" });
    expect(s.get()).toMatchObject({ open: true, title: "Lift", status: "building", lesson: null });
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    expect(s.get()).toMatchObject({ status: "drawing", step: 1, maxStep: 3, id: "ls_1" });
  });

  it("sends the frame's report to the backend with the lesson's id", () => {
    const l = fakeLink();
    const s = createExplainStore();
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    s.frameReport({ ok: false, error: "TypeError: x", warnings: [], picture: null, ms: 10 });
    expect(l.report).toHaveBeenCalledWith(expect.objectContaining({ id: "ls_1", ok: false, error: "TypeError: x" }));
    expect(s.get().status).toBe("failed");
    s.frameReport({ ok: true, error: "", warnings: [], picture: null, ms: 10 });
    expect(s.get().status).toBe("ready");
  });

  it("narrates one step at a time and moves on only when Polly has said it and her audio has played", () => {
    vi.useFakeTimers();
    const l = fakeLink();
    const s = createExplainStore();
    s.setVoice(true);
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    s.handle({ type: "companion.explain.speak", id: "ls_1", lead: "Here's lift." });
    expect(l.narrate).toHaveBeenLastCalledWith("ls_1", 1, "Here's lift. This is the wing.");
    expect(s.get()).toMatchObject({ playing: true, step: 1 });
    s.handle({ type: "companion.live.transcript", role: "voice", text: "Here's lift. This is the wing." });
    l.idle = false;
    s.handle({ type: "companion.live.narrated", id: "ls_1", n: 1 });
    vi.advanceTimersByTime(600);
    expect(s.get().step).toBe(1); // her audio is still playing here
    l.idle = true;
    vi.advanceTimersByTime(200);
    expect(s.get().step).toBe(2);
    expect(l.narrate).toHaveBeenLastCalledWith("ls_1", 2, "Air speeds up over the top of it.");
  });

  it("does not take an older reply's end for the step's (too few of its words heard)", () => {
    vi.useFakeTimers();
    const l = fakeLink();
    const s = createExplainStore();
    s.setVoice(true);
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    s.handle({ type: "companion.explain.speak", id: "ls_1", lead: "" });
    s.handle({ type: "companion.live.narrated", id: "ls_1", n: 1 });
    vi.advanceTimersByTime(500);
    expect(s.get().step).toBe(1);
    expect(l.narrate).toHaveBeenCalledTimes(1);
  });

  it("moves on when a step never comes back", () => {
    vi.useFakeTimers();
    const l = fakeLink();
    const s = createExplainStore();
    s.setVoice(true);
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    s.handle({ type: "companion.explain.speak", id: "ls_1", lead: "" });
    vi.advanceTimersByTime(2000 * 2 + STEP_GRACE_MS + 1);
    expect(s.get().step).toBe(2);
    expect(l.narrate).toHaveBeenCalledTimes(2);
  });

  it("Back, Next and the dots say that step; with the speaker off they only move", () => {
    vi.useFakeTimers();
    const l = fakeLink();
    const s = createExplainStore();
    s.setVoice(true);
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    s.goStep(3);
    expect(l.narrate).toHaveBeenLastCalledWith("ls_1", 3, "That makes lift.");
    expect(s.get()).toMatchObject({ step: 3, playing: true });
    s.setVoice(false);
    expect(l.hush).toHaveBeenCalledTimes(1);
    expect(s.get()).toMatchObject({ voice: false, playing: false });
    s.goStep(1);
    expect(l.narrate).toHaveBeenCalledTimes(1);
    expect(s.get().step).toBe(1);
    s.setVoice(true);
    expect(l.narrate).toHaveBeenLastCalledWith("ls_1", 1, "This is the wing.");
  });

  it("stops where it is when the user speaks over her, and hushes her when the window closes", () => {
    vi.useFakeTimers();
    const l = fakeLink();
    const s = createExplainStore();
    s.setVoice(true);
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    s.handle({ type: "companion.explain.speak", id: "ls_1", lead: "" });
    s.handle({ type: "companion.live.interrupted" });
    expect(s.get().playing).toBe(false);
    vi.advanceTimersByTime(60000);
    expect(l.narrate).toHaveBeenCalledTimes(1);
    s.goStep(2);
    s.close();
    expect(l.hush).toHaveBeenCalled();
  });

  it("with the speaker off, a new lesson waits for the user", () => {
    const l = fakeLink();
    const s = createExplainStore();
    s.setVoice(false);
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    s.handle({ type: "companion.explain.speak", id: "ls_1", lead: "Hi." });
    expect(l.narrate).not.toHaveBeenCalled();
    expect(s.get()).toMatchObject({ playing: false, step: 1 });
  });

  it("keeps the old lesson while a new one is drawn, and closes on close", () => {
    const s = createExplainStore();
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    s.handle({ type: "companion.explain.start", title: "Drag" });
    expect(s.get().lesson?.title).toBe("Lift");
    expect(s.get().note).toMatch(/Drag/);
    s.handle({ type: "companion.explain.close" });
    expect(s.get().open).toBe(false);
  });

  it("ignores a speak for another lesson", () => {
    const s = createExplainStore();
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    s.handle({ type: "companion.explain.speak", id: "ls_9" });
    expect(s.get().playing).toBe(false);
  });
});

describe("loop guards", () => {
  it("guard every braced loop and leave strings and comments alone", () => {
    const code = 'for (let i = 0; i < n; i++) { a(); }\nwhile (x) {\n y(); }\ndo { z(); } while (w);\nconst s = "for (;;) {";\n// while (1) {\nconst f = (a) => { for (const p of pts) { q(p); } };';
    const out = guardLoops(code, "G;");
    expect(out).toContain("for (let i = 0; i < n; i++) {G; a(); }");
    expect(out).toContain("while (x) {G;");
    expect(out).toContain("do {G; z(); } while (w);");
    expect(out).toContain('const s = "for (;;) {";');
    expect(out).toContain("// while (1) {");
    expect(out).toContain("for (const p of pts) {G; q(p); }");
    expect(out.match(/G;/g)).toHaveLength(4);
  });

  it("know a loop from a word that contains one, and parentheses inside the condition", () => {
    const out = guardLoops("const forward = 1; doIt(); while (f(g(1), ')')) { k(); }", "G;");
    expect(out).toBe("const forward = 1; doIt(); while (f(g(1), ')')) {G; k(); }");
  });

  it("are in the frame's document", () => {
    expect(lessonDocument({ mode: "3d", code: "while (true) { }" }, "id", "")).toContain("while (true) {__lp(); }");
  });
});

describe("a lesson the brain could not draw", () => {
  afterEach(() => vi.useRealTimers());

  it("says so and closes an empty window by itself", () => {
    vi.useFakeTimers();
    const s = createExplainStore();
    s.handle({ type: "companion.explain.start", title: "Lift" });
    s.handle({ type: "companion.explain.error", id: "pending", message: "Polly couldn't draw this one." });
    expect(s.get()).toMatchObject({ open: true, status: "failed", note: "Polly couldn't draw this one." });
    vi.advanceTimersByTime(ERROR_CLOSE_MS + 1);
    expect(s.get().open).toBe(false);
  });

  it("keeps a lesson that is on screen and only adds the note", () => {
    const s = createExplainStore();
    s.handle({ type: "companion.explain.show", id: "ls_1", lesson: LESSON });
    s.frameReport({ ok: true, error: "", warnings: [], picture: null, ms: 1 });
    s.handle({ type: "companion.explain.error", id: "ls_1", message: "Polly couldn't draw this one." });
    expect(s.get()).toMatchObject({ open: true, status: "ready", note: "Polly couldn't draw this one." });
  });
});
