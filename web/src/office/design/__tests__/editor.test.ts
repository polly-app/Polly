import { describe, expect, it } from "vitest";
import { applyOps, emptyDoc, inverseOps, problems } from "../../../shared/design/ops";
import type { DesignDoc, Op } from "../../../shared/design/types";
import { fitBox, stepZoom, toScreen, toWorld, zoomAt } from "../camera";
import { copyPayload, MARKER, parsePayload, pasteOps, serialize } from "../clipboard";
import { flipOps, flipPath, parsePath } from "../flip";
import { apply, docBoxes, worldBox, worldCorners, worldMatrix } from "../geom";
import { History, mergeKey, stillValid } from "../history";
import { enterTarget, pick, pickable, roots } from "../hit";
import { exportName, fileKind, frameHtmlPage, importDocOps, readDesignJson, svgPaint, svgToVector } from "../importExport";
import { gapsFor, snapMove, snapResize } from "../snap";
import { materialize, SyncState } from "../sync";
import { drawBox, fillToFixed, lineEnds, lineFromPoints, localToParent, resizeBox, rotateAngle, scaleInto } from "../transform";

const seq = (prefix = "n") => {
  let n = 0;
  return () => `${prefix}${++n}`;
};

const near = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

/** page-1 > screen (frame 400x800) > [card (frame) > [title (text), icon (rect)], group > [a, b]], loose rect at top level. */
function sample(): DesignDoc {
  const ops: Op[] = [
    {
      op: "create",
      parent: "page-1",
      node: {
        id: "screen",
        type: "frame",
        x: 0,
        y: 0,
        w: 400,
        h: 800,
        children: [
          { id: "card", type: "frame", x: 20, y: 40, w: 200, h: 100, children: [{ id: "title", type: "text", text: "Hi", x: 10, y: 10 }, { id: "icon", type: "rect", x: 150, y: 10, w: 24, h: 24 }] },
          { id: "grp", type: "group", children: [{ id: "a", type: "rect", x: 20, y: 300, w: 50, h: 50 }, { id: "b", type: "rect", x: 100, y: 300, w: 50, h: 50 }] },
        ],
      },
    },
    { op: "create", parent: "page-1", node: { id: "loose", type: "rect", x: 600, y: 0, w: 100, h: 100 } },
  ];
  return applyOps(emptyDoc("Test"), ops).doc;
}

describe("camera", () => {
  it("maps page to screen and back", () => {
    const c = { x: 30, y: -20, zoom: 2 };
    const p = { x: 12.5, y: 40 };
    const s = toScreen(c, p);
    expect(s).toEqual({ x: 55, y: 60 });
    expect(toWorld(c, s)).toEqual(p);
  });
  it("zooms about the pointer", () => {
    const c = { x: 100, y: 50, zoom: 1 };
    const at = { x: 300, y: 200 };
    const before = toWorld(c, at);
    const z = zoomAt(c, at, 3);
    expect(z.zoom).toBe(3);
    const after = toWorld(z, at);
    near(after.x, before.x);
    near(after.y, before.y);
  });
  it("clamps and steps zoom", () => {
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 }, 1000).zoom).toBe(64);
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(0.8, 1)).toBe(1);
  });
  it("fits a box centred", () => {
    const c = fitBox({ x: 100, y: 100, w: 400, h: 800 }, 1000, 1000, 100);
    expect(c.zoom).toBe(1);
    const centre = toScreen(c, { x: 300, y: 500 });
    expect(centre).toEqual({ x: 500, y: 500 });
    expect(fitBox({ x: 0, y: 0, w: 4000, h: 1000 }, 1000, 1000, 100).zoom).toBeCloseTo(0.2);
  });
});

describe("geometry", () => {
  it("composes rotated parents", () => {
    const doc = applyOps(emptyDoc(), [
      { op: "create", parent: "page-1", node: { id: "f", type: "frame", x: 100, y: 100, w: 200, h: 100, rotation: 90 } },
      { op: "create", parent: "f", node: { id: "r", type: "rect", x: 0, y: 0, w: 10, h: 10 } },
    ]).doc;
    const m = worldMatrix(doc, "r", docBoxes(doc));
    // The frame turns about its centre (200, 150): its top-left lands at (250, 50).
    const tl = apply(m, { x: 0, y: 0 });
    near(tl.x, 250);
    near(tl.y, 50);
    const corners = worldCorners(doc, "f", docBoxes(doc));
    near(corners[0].x, 250);
    near(corners[2].x, 150);
    const b = worldBox(doc, "f", docBoxes(doc));
    near(b.w, 100);
    near(b.h, 200);
  });
});

describe("hit rules", () => {
  const ctx = { selection: [] as string[], entered: null, deep: false };
  it("picks a screen's direct child, a group whole, a nested frame whole", () => {
    const doc = sample();
    expect(pick(doc, ["title", "card", "screen"], ctx)).toBe("card");
    expect(pick(doc, ["a", "grp", "screen"], ctx)).toBe("grp");
    expect(pick(doc, ["screen"], ctx)).toBe("screen");
    expect(pick(doc, ["loose"], ctx)).toBe("loose");
    expect(pick(doc, [], ctx)).toBeNull();
  });
  it("Cmd-click picks the deepest layer", () => {
    const doc = sample();
    expect(pick(doc, ["title", "card", "screen"], { ...ctx, deep: true })).toBe("title");
  });
  it("siblings of the selection are picked directly", () => {
    const doc = sample();
    expect(pick(doc, ["b", "grp", "screen"], { ...ctx, selection: ["a"] })).toBe("b");
    expect(pick(doc, ["icon", "card", "screen"], { ...ctx, selection: ["title"] })).toBe("icon");
    // Outside the opened scope the usual rule holds.
    expect(pick(doc, ["b", "grp", "screen"], { ...ctx, selection: ["title"] })).toBe("grp");
  });
  it("double-click goes one level in", () => {
    const doc = sample();
    expect(enterTarget(doc, "grp", ["a", "grp", "screen"])).toBe("a");
    expect(enterTarget(doc, "card", ["title", "card", "screen"])).toBe("title");
    expect(enterTarget(doc, "title", ["title", "card", "screen"])).toBeNull();
    expect(pick(doc, ["a", "grp", "screen"], { ...ctx, entered: "grp" })).toBe("a");
  });
  it("skips locked and hidden layers", () => {
    let doc = sample();
    doc = applyOps(doc, [{ op: "update", id: "card", set: { locked: true } }]).doc;
    expect(pickable(doc, "title")).toBe(false);
    expect(pick(doc, ["title", "card", "screen"], ctx)).toBe("screen");
    doc = applyOps(doc, [{ op: "update", id: "loose", set: { visible: false } }]).doc;
    expect(pick(doc, ["loose"], ctx)).toBeNull();
  });
  it("keeps only selection roots", () => {
    const doc = sample();
    expect(roots(doc, ["title", "card", "loose"])).toEqual(["card", "loose"]);
  });
});

describe("transform", () => {
  it("resizes from the east handle keeping the west side", () => {
    const b = resizeBox({ x: 10, y: 10, w: 100, h: 50 }, 0, "e", { x: 110, y: 30 }, { x: 140, y: 90 }, { shift: false, alt: false });
    expect(b).toEqual({ x: 10, y: 10, w: 130, h: 50 });
  });
  it("Option resizes from the centre, Shift keeps the ratio", () => {
    const c = resizeBox({ x: 0, y: 0, w: 100, h: 50 }, 0, "se", { x: 100, y: 50 }, { x: 120, y: 50 }, { shift: false, alt: true });
    expect(c).toEqual({ x: -20, y: 0, w: 140, h: 50 });
    // Along the diagonal: the pointer's move projected onto it, the ratio kept.
    const s = resizeBox({ x: 0, y: 0, w: 100, h: 50 }, 0, "se", { x: 100, y: 50 }, { x: 200, y: 100 }, { shift: true, alt: false });
    expect(s).toEqual({ x: 0, y: 0, w: 200, h: 100 });
    const off = resizeBox({ x: 0, y: 0, w: 100, h: 50 }, 0, "se", { x: 100, y: 50 }, { x: 200, y: 60 }, { shift: true, alt: false });
    near(off.w, 184);
    near(off.h, 92);
  });
  it("a ratio-locked corner on a wide, short box follows the pointer, not the small side", () => {
    // A 220 x 28 line of type; the pointer goes 30 right and 20 down.
    const b = resizeBox({ x: 0, y: 0, w: 220, h: 28 }, 0, "se", { x: 220, y: 28 }, { x: 250, y: 48 }, { shift: true, alt: false });
    expect(b.w / b.h).toBeCloseTo(220 / 28, 6);
    expect(b.w).toBeGreaterThan(240);
    expect(b.w).toBeLessThan(260);
  });
  it("the Scale tool fixes a side that filled its parent and leaves hug sides", () => {
    const n = (h: string, v: string) => ({ sizing: { h, v } }) as unknown as Parameters<typeof fillToFixed>[0];
    expect(fillToFixed(n("fill", "hug"))).toEqual({ sizing: { h: "fixed", v: "hug" } });
    expect(fillToFixed(n("hug", "fill"))).toEqual({ sizing: { h: "hug", v: "fixed" } });
    expect(fillToFixed(n("fixed", "hug"))).toEqual({});
  });
  it("a rotated resize keeps the opposite corner where it was", () => {
    const start = { x: 50, y: 80, w: 120, h: 60 };
    for (const rot of [30, -45, 90, 135]) {
      const anchorBefore = localToParent(start, rot, { x: 0, y: 0 }); // nw stays when dragging se
      const b = resizeBox(start, rot, "se", { x: 0, y: 0 }, { x: 37, y: -12 }, { shift: false, alt: false });
      const anchorAfter = localToParent(b, rot, { x: 0, y: 0 });
      near(anchorAfter.x, anchorBefore.x);
      near(anchorAfter.y, anchorBefore.y);
      expect(b.w).not.toBe(start.w);
      // And the handle went where the pointer went (along the box's own axes).
      const seBefore = localToParent(start, rot, { x: start.w, y: start.h });
      const seAfter = localToParent(b, rot, { x: b.w, y: b.h });
      near(seAfter.x - seBefore.x, 37, 1e-6);
      near(seAfter.y - seBefore.y, -12, 1e-6);
    }
    // An edge handle on a rotated box keeps the far edge's middle.
    const rot = 60;
    const midW = localToParent(start, rot, { x: 0, y: start.h / 2 });
    const b = resizeBox(start, rot, "e", { x: 0, y: 0 }, { x: 20, y: 20 }, { shift: false, alt: false });
    const after = localToParent(b, rot, { x: 0, y: b.h / 2 });
    near(after.x, midW.x);
    near(after.y, midW.y);
    expect(b.h).toBe(start.h);
  });
  it("rotates with a 15 degree snap", () => {
    const c = { x: 0, y: 0 };
    expect(rotateAngle(0, c, { x: 10, y: 0 }, { x: 0, y: 10 }, false)).toBe(90);
    expect(rotateAngle(0, c, { x: 10, y: 0 }, { x: 10, y: 2 }, true)).toBe(15);
    expect(rotateAngle(170, c, { x: 10, y: 0 }, { x: 0, y: 10 }, false)).toBe(-100);
  });
  it("draws boxes and lines", () => {
    expect(drawBox({ x: 10, y: 10 }, { x: 0, y: 30 }, { shift: false, alt: false })).toEqual({ x: 0, y: 10, w: 10, h: 20 });
    expect(drawBox({ x: 0, y: 0 }, { x: 10, y: 30 }, { shift: true, alt: false })).toEqual({ x: 0, y: 0, w: 30, h: 30 });
    const line = lineFromPoints({ x: 0, y: 0 }, { x: 0, y: 100 });
    expect(line.rotation).toBe(90);
    near(line.w, 100);
    const [a, b] = lineEnds(line);
    near(a.x, 0);
    near(a.y, 0);
    near(b.y, 100);
  });
  it("scales boxes inside a multi-selection box", () => {
    const b = scaleInto({ x: 10, y: 10, w: 10, h: 10 }, 0, { x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 200, h: 50 });
    expect(b).toEqual({ x: 20, y: 5, w: 20, h: 5 });
  });
  it("flips paths and children", () => {
    expect(parsePath("M1 2 3 4z").map((c) => c.cmd)).toEqual(["M", "L", "z"]);
    expect(flipPath("M2 4L10 4", "h", 12)).toBe("M22 4L14 4");
    expect(flipPath("m2 4l3 0", "h", 12)).toBe("m22 4l-3 0");
    expect(flipPath("M0 0A5 5 0 0 1 10 0", "h", 5)).toBe("M10 0A5 5 0 0 0 0 0");
    const doc = sample();
    // One layer flips in place.
    const one = applyOps(doc, flipOps(doc, ["card"], "h")).doc;
    expect(one.nodes.card).toMatchObject({ x: 20, flipX: true });
    expect(one.nodes.icon.x).toBe(150);
    // A turned layer turns the other way, so it mirrors across the screen's axis.
    const turned = applyOps(doc, [{ op: "update", id: "loose", set: { rotation: 30 } }]).doc;
    expect(applyOps(turned, flipOps(turned, ["loose"], "v")).doc.nodes.loose).toMatchObject({ rotation: -30, flipY: true, x: 600 });
    // A group flips its layers, mirroring their places about the group's centre.
    const g = applyOps(doc, flipOps(doc, ["grp"], "h")).doc;
    const a = g.nodes.a;
    const b = g.nodes.b;
    expect(a).toMatchObject({ flipX: true });
    expect(b).toMatchObject({ flipX: true });
    expect(g.nodes.grp.x + a.x).toBe(100);
    expect(g.nodes.grp.x + b.x).toBe(20);
    // Several layers mirror as one.
    const two = applyOps(doc, flipOps(doc, ["a", "b"], "h")).doc;
    expect(two.nodes.grp.x + two.nodes.a.x).toBe(100);
  });
});

describe("snapping", () => {
  const others = [{ x: 0, y: 0, w: 100, h: 100 }];
  it("snaps edges within the threshold and draws a guide", () => {
    const r = snapMove({ x: 104, y: 0, w: 50, h: 50 }, others, null, 6);
    expect(r.dx).toBe(-4);
    expect(r.dy).toBe(0);
    expect(r.guides.some((g) => g.x1 === 100 && g.x2 === 100)).toBe(true);
    expect(snapMove({ x: 110, y: 200, w: 50, h: 50 }, others, null, 6).dx).toBe(0);
  });
  it("snaps centres and the parent", () => {
    const r = snapMove({ x: 23, y: 300, w: 50, h: 50 }, [], { x: 0, y: 0, w: 100, h: 1000 }, 6);
    expect(r.dx).toBe(2); // centre 48 -> 50
  });
  it("measures gaps to neighbours", () => {
    const gaps = gapsFor({ x: 130, y: 10, w: 20, h: 20 }, others);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].value).toBe(30);
  });
  it("snaps only the moved sides on resize", () => {
    const r = snapResize({ x: 200, y: 0, w: 97, h: 50 }, { left: false, right: true, top: false, bottom: false }, [{ x: 300, y: 0, w: 10, h: 10 }], null, 6);
    expect(r.box.w).toBe(100);
    expect(r.box.x).toBe(200);
  });
});

describe("history", () => {
  const edit = (doc: DesignDoc, ops: Op[]) => {
    const after = applyOps(doc, ops).doc;
    return { after, inverse: inverseOps(doc, after) };
  };
  it("undoes and redoes", () => {
    const h = new History();
    const d0 = sample();
    const { after: d1, inverse } = edit(d0, [{ op: "update", id: "loose", set: { x: 700 } }]);
    h.record(inverse, null, 0);
    const u = h.take("undo", d1)!;
    expect(u.doc.nodes.loose.x).toBe(600);
    h.pushOpposite("undo", inverseOps(d1, u.doc), 1);
    const r = h.take("redo", u.doc)!;
    expect(r.doc.nodes.loose.x).toBe(700);
  });
  it("merges edits to the same property within 1.5 s", () => {
    const h = new History();
    let doc = sample();
    const key = mergeKey(["loose"], ["x"]);
    for (const [x, t] of [
      [601, 0],
      [602, 500],
      [603, 1900],
    ]) {
      const e = edit(doc, [{ op: "update", id: "loose", set: { x } }]);
      h.record(e.inverse, key, t);
      doc = e.after;
    }
    expect(h.undoStack).toHaveLength(1);
    expect(h.take("undo", doc)!.doc.nodes.loose.x).toBe(600);
    // A gap over 1.5 s starts a new entry.
    const e = edit(doc, [{ op: "update", id: "loose", set: { x: 650 } }]);
    h.record(e.inverse, key, 4000);
    expect(h.undoStack).toHaveLength(1);
    h.record(inverseOps(e.after, applyOps(e.after, [{ op: "update", id: "loose", set: { x: 1 } }]).doc), mergeKey(["loose"], ["y"]), 4100);
    expect(h.undoStack).toHaveLength(2);
  });
  it("skips an entry whose layers are gone", () => {
    const h = new History();
    const d0 = sample();
    const e1 = edit(d0, [{ op: "update", id: "a", set: { x: 30 } }]);
    h.record(e1.inverse, null, 0);
    const e2 = edit(e1.after, [{ op: "update", id: "loose", set: { y: 30 } }]);
    h.record(e2.inverse, null, 10);
    // Someone else deletes "loose": the newer entry is skipped, the older one runs.
    const gone = applyOps(e2.after, [{ op: "delete", id: "loose" }]).doc;
    const u = h.take("undo", gone)!;
    expect(u.skipped).toBe(1);
    expect(u.doc.nodes.a).toEqual(d0.nodes.a);
    expect(u.doc.nodes.grp).toEqual(d0.nodes.grp);
    expect(stillValid([{ op: "update", id: "nope", set: { x: 1 } }], gone)).toEqual([]);
  });
  it("undoes wrapping layers in a new frame (child order fitted mid-batch)", () => {
    const h = new History();
    const d0 = sample();
    const after = applyOps(d0, [
      { op: "create", parent: "screen", index: 1, node: { id: "wrap", type: "frame", layout: { mode: "column", gap: 8, padding: [0, 0, 0, 0], align: "start", justify: "start", wrap: false } } },
      { op: "move", id: "card", parent: "wrap" },
      { op: "move", id: "grp", parent: "wrap" },
    ]).doc;
    h.record(inverseOps(d0, after), null, 0);
    const u = h.take("undo", after)!;
    expect(u.skipped).toBe(0);
    expect(u.doc.nodes.wrap).toBeUndefined();
    expect((u.doc.nodes.screen as { children: string[] }).children).toEqual(["card", "grp"]);
    expect(problems(u.doc)).toEqual([]);
  });
  it("fits a stale child order to the children there are now", () => {
    const doc = sample();
    const ops = stillValid([{ op: "reorder", parent: "card", children: ["icon", "gone", "title"] }], doc);
    expect(ops).toEqual([{ op: "reorder", parent: "card", children: ["icon", "title"] }]);
  });
});

describe("sync", () => {
  it("gives every created node a real id", () => {
    const { ops, ids } = materialize(
      [
        { op: "create", parent: "page-1", node: { id: "$f", type: "frame", children: [{ type: "rect" }] } },
        { op: "update", id: "$f", set: { x: 5 } },
      ],
      seq("r"),
    );
    expect(ids).toEqual({ $f: "r1" });
    const create = ops[0] as Extract<Op, { op: "create" }>;
    expect(create.node.id).toBe("r1");
    expect(create.node.children![0].id).toBe("r2");
    expect(ops[1]).toEqual({ op: "update", id: "r1", set: { x: 5 } });
    // The backend makes the same ids.
    const a = applyOps(emptyDoc(), ops, seq("other")).doc;
    expect(Object.keys(a.nodes).sort()).toEqual(["r1", "r2"]);
  });
  it("rebases pending batches on someone else's batch", () => {
    const s = new SyncState(sample(), 1);
    s.local({ batchId: "b1", ops: [{ op: "update", id: "loose", set: { x: 900 } }] });
    expect(s.view.nodes.loose.x).toBe(900);
    // Mira moves it in y and renames "a" first (rev 2).
    const out = s.remote({ rev: 2, batchId: "agent", ops: [{ op: "update", id: "loose", set: { y: 50, x: 10 } }] });
    expect(out.changed).toBe(true);
    expect(s.view.nodes.loose.x).toBe(900); // ours on top: last writer wins per property
    expect(s.view.nodes.loose.y).toBe(50);
    expect(s.confirmed.nodes.loose.x).toBe(10);
    // Our echo arrives (rev 3).
    s.remote({ rev: 3, batchId: "b1", ops: [{ op: "update", id: "loose", set: { x: 900 } }] });
    expect(s.pending).toHaveLength(0);
    expect(s.confirmed.nodes.loose.x).toBe(900);
    expect(s.view).toBe(s.confirmed);
  });
  it("drops a pending batch that no longer applies", () => {
    const s = new SyncState(sample(), 1);
    s.local({ batchId: "b1", ops: [{ op: "update", id: "a", set: { x: 1 } }] });
    const out = s.remote({ rev: 2, batchId: "x", ops: [{ op: "delete", id: "grp" }] });
    expect(out.dropped.map((b) => b.batchId)).toEqual(["b1"]);
    expect(s.view.nodes.a).toBeUndefined();
    expect(problems(s.view)).toEqual([]);
  });
  it("takes an answer before its echo, and spots a gap", () => {
    const s = new SyncState(sample(), 5);
    s.local({ batchId: "b1", ops: [{ op: "update", id: "loose", set: { x: 1 } }] });
    s.acked("b1", 6);
    expect(s.rev).toBe(6);
    expect(s.pending).toHaveLength(0);
    expect(s.remote({ rev: 6, batchId: "b1", ops: [] }).changed).toBe(false);
    s.remote({ rev: 8, batchId: "z", ops: [] });
    expect(s.gap()).toBe(true);
    s.remote({ rev: 7, batchId: "y", ops: [] });
    expect(s.gap()).toBe(false);
    expect(s.rev).toBe(8);
  });
  it("a refused batch drops it and every later one", () => {
    const s = new SyncState(sample(), 1);
    s.local({ batchId: "b1", ops: [{ op: "update", id: "loose", set: { x: 1 } }] });
    s.local({ batchId: "b2", ops: [{ op: "update", id: "loose", set: { x: 2 } }] });
    const out = s.refused("b1");
    expect(out.reload).toBe(true);
    expect(out.dropped).toHaveLength(2);
    expect(s.view.nodes.loose.x).toBe(600);
  });
});

describe("clipboard", () => {
  it("round-trips a payload and pastes with fresh ids", () => {
    const doc = sample();
    const payload = copyPayload(doc, ["card", "title", "loose"]);
    expect(payload.items.map((i) => i.node.name)).toEqual(["Frame", "Rectangle"]);
    const text = serialize(payload);
    expect(text).toContain(MARKER);
    const back = parsePayload(text)!;
    expect(back.items).toHaveLength(2);
    expect(parsePayload("hello")).toBeNull();
    expect(parsePayload(`{"marker":"${MARKER}","items":[{}]}`)).toBeNull();
    const { ops, ids } = pasteOps(back, { parent: "page-1", dx: 10, dy: 10 }, seq("p"));
    const after = applyOps(doc, ops).doc;
    expect(problems(after)).toEqual([]);
    expect(ids).toHaveLength(2);
    expect(after.nodes[ids[0]].x).toBe(30);
    expect((after.nodes[ids[0]] as { children: string[] }).children).toHaveLength(2);
    expect(Object.keys(after.nodes)).toHaveLength(Object.keys(doc.nodes).length + 4);
  });
});

describe("import and export", () => {
  it("turns a simple icon SVG into a vector", () => {
    const svg = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><title>check</title><path d="M20 6 9 17l-5-5"/><circle cx="12" cy="12" r="10"/><rect x="2" y="2" width="4" height="4" rx="1" fill="#F00"/></svg>`;
    const node = svgToVector(svg, "check")!;
    expect(node.type).toBe("vector");
    expect(node.viewBox).toEqual([0, 0, 24, 24]);
    const paths = node.paths as { fill: string; stroke: string; strokeWidth: number; cap: string }[];
    expect(paths).toHaveLength(3);
    expect(paths[0]).toMatchObject({ fill: "none", stroke: "current", strokeWidth: 2, cap: "round" });
    expect(paths[2].fill).toBe("#ff0000");
    const doc = applyOps(emptyDoc(), [{ op: "create", parent: "page-1", node }]).doc;
    expect(problems(doc)).toEqual([]);
  });
  it("leaves rich SVGs as pictures", () => {
    expect(svgToVector(`<svg viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect width="10" height="10" fill="url(#g)"/></svg>`)).toBeNull();
    expect(svgToVector(`<svg viewBox="0 0 10 10"><g transform="rotate(4)"><path d="M0 0h10"/></g></svg>`)).toBeNull();
    expect(svgToVector(`<svg viewBox="0 0 10 10"><text>hi</text></svg>`)).toBeNull();
    expect(svgToVector(`<svg><path d="M0 0"/>`)).toBeNull();
    expect(svgPaint("rgb(255, 0, 0)")).toBe("#ff0000");
    expect(svgPaint("hsl(0,0,0)")).toBeNull();
  });
  it("imports a Polly design file as new pages", () => {
    const src = sample();
    const read = readDesignJson(JSON.stringify(src));
    expect("doc" in read).toBe(true);
    const target = applyOps(emptyDoc(), [{ op: "create", parent: "page-1", node: { id: "screen", type: "frame" } }]).doc;
    const { ops } = materialize(importDocOps((read as { doc: DesignDoc }).doc), seq("i"));
    const after = applyOps(target, ops).doc;
    expect(after.pages).toHaveLength(2);
    expect(Object.keys(after.nodes)).toHaveLength(1 + Object.keys(src.nodes).length);
    expect(problems(after)).toEqual([]);
    expect(readDesignJson("{")).toEqual({ error: "That file is not JSON." });
    expect("error" in readDesignJson(`{"pages":[{"id":"p","name":"P","background":"#ffffff","children":["x"]}],"nodes":{}}`)).toBe(true);
  });
  it("writes a frame as an HTML page", () => {
    const html = frameHtmlPage(sample(), "card", () => "");
    expect(html).toContain("<!doctype html>");
    expect(html).toContain(">Hi</div>");
    expect(html).toContain("position: relative");
  });
  it("names exports and recognises files", () => {
    expect(exportName("Home / Hero", "png", 2)).toBe("Home Hero@2x.png");
    expect(fileKind("a.SVG", "")).toBe("svg");
    expect(fileKind("photo.jpeg", "")).toBe("image");
    expect(fileKind("x.json", "")).toBe("json");
    expect(fileKind("x.txt", "text/plain")).toBeNull();
  });
});

describe("demo files", () => {
  it("builds every sample without problems", async () => {
    const { SAMPLES, blankDoc } = await import("../demoDocs");
    for (const make of Object.values(SAMPLES)) {
      const doc = make();
      expect(problems(doc)).toEqual([]);
      expect(doc.pages[0].children.length).toBeGreaterThan(0);
    }
    expect(Object.keys(blankDoc().nodes)).toHaveLength(1);
  });
});

describe("wheel zoom", () => {
  it("zooms gently per notch and stays symmetric", async () => {
    const { wheelZoomFactor } = await import("../camera");
    expect(wheelZoomFactor(-100, 0)).toBeLessThan(1.4);
    expect(wheelZoomFactor(-100, 0)).toBeGreaterThan(1.2);
    expect(wheelZoomFactor(4, 0) * wheelZoomFactor(-4, 0)).toBeCloseTo(1);
  });
});

describe("scale tool", () => {
  it("scales type, strokes, radii, effects and spacing inside", async () => {
    const { scaledProps, scaleInsideOps } = await import("../transform");
    let doc = sample();
    doc = applyOps(doc, [
      { op: "update", id: "card", set: { radius: [4, 4, 0, 0], stroke: { color: "#000000", width: 2 }, effects: [{ type: "drop-shadow", x: 0, y: 4, blur: 8, spread: 1, color: "#00000040" }], layout: { mode: "column", gap: 10, padding: [8, 8, 8, 8] } } },
      { op: "update", id: "title", set: { size: 16, lineHeight: 20, letterSpacing: 0.5 } },
    ]).doc;
    const own = scaledProps(doc.nodes.card, 2);
    expect(own).toMatchObject({ w: 400, h: 200, radius: [8, 8, 0, 0], stroke: { width: 4 }, layout: { gap: 20, padding: [16, 16, 16, 16] } });
    expect((own.effects as { y: number; blur: number; spread: number }[])[0]).toMatchObject({ y: 8, blur: 16, spread: 2 });
    const after = applyOps(doc, [{ op: "update", id: "card", set: own }, ...scaleInsideOps(doc, "card", 2)]).doc;
    expect(after.nodes.title).toMatchObject({ size: 32, lineHeight: 40, letterSpacing: 1, x: 20, y: 20 });
    expect(after.nodes.icon).toMatchObject({ x: 300, w: 48, h: 48 });
  });
});

describe("option-hover measuring", () => {
  it("measures to a parent's sides, a neighbour's gap, and overlapping edges", async () => {
    const { distances } = await import("../snap");
    const inner = distances({ x: 10, y: 20, w: 30, h: 10 }, { x: 0, y: 0, w: 100, h: 100 });
    expect(inner.map((d) => d.value)).toEqual([10, 60, 20, 70]);
    const apart = distances({ x: 0, y: 0, w: 10, h: 10 }, { x: 30, y: 5, w: 10, h: 10 });
    expect(apart).toHaveLength(1);
    expect(apart[0]).toMatchObject({ value: 20, y1: 7.5 });
    const diagonal = distances({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 30, w: 10, h: 10 });
    expect(diagonal.map((d) => d.value)).toEqual([10, 20]);
    const overlap = distances({ x: 0, y: 0, w: 20, h: 20 }, { x: 5, y: 10, w: 30, h: 30 });
    expect(overlap.map((d) => d.value)).toEqual([5, 15, 10, 20]);
  });
});

describe("remote batches without ids", () => {
  it("reload instead of minting other ids than the backend", async () => {
    const { needsServerIds } = await import("../sync");
    expect(needsServerIds([{ op: "create", parent: "page-1", node: { type: "rect" } }])).toBe(true);
    expect(needsServerIds([{ op: "create", parent: "page-1", node: { id: "$a", type: "rect" } }])).toBe(true);
    expect(needsServerIds([{ op: "create", parent: "page-1", node: { id: "r1", type: "frame", children: [{ type: "rect" }] } }])).toBe(true);
    expect(needsServerIds([{ op: "create", parent: "page-1", node: { id: "r1", type: "frame", children: [{ id: "r2", type: "rect" }] } }])).toBe(false);
    expect(needsServerIds([{ op: "update", id: "x", set: { x: 1 } }])).toBe(false);
    const s = new SyncState(sample(), 1);
    expect(s.remote({ rev: 2, batchId: "agent", ops: [{ op: "create", parent: "page-1", node: { type: "rect" } }] }).reload).toBe(true);
    expect(s.rev).toBe(1);
  });
});
