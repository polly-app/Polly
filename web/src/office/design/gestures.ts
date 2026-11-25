// Pointer gestures on the canvas: pan, move (with snapping, re-parenting and auto-layout
// reordering, Option to duplicate), resize, rotate, line ends, draw a new layer, marquee, and
// placing a comment. Each gesture works from a snapshot taken when it started, shows its ops as
// a preview while the pointer moves and commits them once when it is released.

import { childrenOf, isWithin, normalAngle } from "../../shared/design/ops";
import { deviceById } from "../../shared/design/presets";
import { inFlow } from "../../shared/design/style";
import type { DesignDoc, FrameNode, NodeInput, NodeType, Op } from "../../shared/design/types";
import type { Camera } from "./camera";
import { type Controller, r2 } from "./controller";

/** Whole pixels, like a pixel grid, for places and sizes made by dragging. */
const px = (v: number) => {
  const out = Math.round(v);
  return out === 0 ? 0 : out;
};
import { angleOf, apply, type Box, boxFrom, IDENTITY, invert, intersects, type Mat, type Point, union } from "./geom";
import { enterTarget, pick, pickable, roots } from "./hit";
import { hitHandle, selectionGeometry } from "./selection";
import { snapMove, snapResize, SNAP_PX } from "./snap";
import { selects, type Tool } from "./store";
import { drawBox, fillToFixed, handleDir, type Handle, lineFromPoints, scaledProps, scaleInsideOps, lockAxis, resizeBox, rotateAbout, rotateAngle, snapDirection } from "./transform";

type Mods = { shift: boolean; alt: boolean; meta: boolean };

type Start = { id: string; parent: string; parentInv: Mat; centre: Point; w: number; h: number; x: number; y: number; rotation: number; flow: boolean };

type Drag =
  | { kind: "pan"; client0: Point; cam0: Camera }
  | {
      kind: "move";
      p0: Point;
      client0: Point;
      started: boolean;
      ids: string[];
      starts: Start[];
      box0: Box;
      siblings: Box[];
      parentBox: Box | null;
      duplicate: boolean;
      dupIds: Record<string, string>;
      flowSiblings: { id: string; mid: number }[] | null;
      flowParentBox: Box | null;
      clickSelect: string[] | null;
    }
  | {
      kind: "resize";
      handle: Handle;
      p0: Point;
      starts: Start[];
      box0: Box;
      single: Start | null;
      siblings: Box[];
      parentBox: Box | null;
      /** For a group or several layers: their neighbours and parent on the page, for snapping. */
      worldSiblings: Box[];
      worldParent: Box | null;
      group: boolean;
      types: Record<string, NodeType>;
      /** The Scale tool: everything inside scales too (type, strokes, radii, effects, spacing). */
      scale: boolean;
      doc0: DesignDoc;
    }
  | { kind: "rotate"; p0: Point; pivot: Point; starts: Start[]; single: boolean }
  | { kind: "end"; id: string; parentInv: Mat; other: Point; end: 0 | 1 }
  | { kind: "draw"; tool: Exclude<Tool, "move" | "scale" | "hand" | "comment">; parent: string; parentInv: Mat; p0: Point; client0: Point; id: string; started: boolean }
  | { kind: "marquee"; p0: Point; client0: Point; additive: boolean; base: string[]; candidates: string[]; clickSelect: string | null; started: boolean };

const SLOP = 3;

export class Gestures {
  drag: Drag | null = null;

  constructor(private ctl: Controller) {}

  private get cam() {
    return this.ctl.state.camera;
  }

  private snapshot(id: string): Start {
    const ctl = this.ctl;
    const n = ctl.doc.nodes[id];
    const b = ctl.boxOf(id);
    return {
      id,
      parent: n.parent,
      parentInv: invert(ctl.parentMatrix(id)),
      centre: ctl.worldCentre(id),
      w: b.w,
      h: b.h,
      x: b.x,
      y: b.y,
      rotation: n.rotation,
      flow: inFlow(n, ctl.doc.nodes[n.parent]),
    };
  }

  // --- Start ---------------------------------------------------------------------------------------

  down(e: PointerEvent): boolean {
    const ctl = this.ctl;
    const s = ctl.state;
    const client = { x: e.clientX, y: e.clientY };
    const p = ctl.toPage(e.clientX, e.clientY);
    const mods: Mods = { shift: e.shiftKey, alt: e.altKey, meta: e.metaKey || e.ctrlKey };
    if (s.editingText) ctl.endTextIfAny();
    if (e.button === 1 || s.spaceHeld || s.tool === "hand") {
      this.drag = { kind: "pan", client0: client, cam0: s.camera };
      return true;
    }
    if (e.button !== 0) return false;

    if (s.tool === "comment") {
      this.placeComment(e, p);
      return false;
    }
    if (!selects(s.tool)) {
      if (s.readOnly) return false;
      const parent = ctl.dropParent(e.clientX, e.clientY);
      this.drag = { kind: "draw", tool: s.tool as Extract<Drag, { kind: "draw" }>["tool"], parent, parentInv: invert(ctl.doc.nodes[parent] ? ctl.worldMatrix(parent) : [1, 0, 0, 1, 0, 0]), p0: p, client0: client, id: crypto.randomUUID().replace(/-/g, "").slice(0, 16), started: false };
      return true;
    }

    // Handles of the current selection come first.
    const geo = selectionGeometry(ctl);
    const canvasPoint = this.canvasPoint(e);
    const handle = geo ? hitHandle(geo, s.camera, canvasPoint) : null;
    if (geo && handle) {
      if (handle.kind === "end" && geo.single && geo.line) {
        const id = geo.single;
        const inv = invert(ctl.parentMatrix(id));
        const other = apply(inv, geo.line[handle.end === 0 ? 1 : 0]);
        this.drag = { kind: "end", id, parentInv: inv, other, end: handle.end };
        return true;
      }
      if (handle.kind === "resize") return this.startResize(handle.handle, p);
      if (handle.kind === "rotate") return this.startRotate(p);
    }

    const hits = ctl.hitsAt(e.clientX, e.clientY);
    const target = pick(ctl.doc, hits, { selection: s.selection, entered: null, deep: mods.meta });
    if (!target) {
      this.startMarquee(p, client, mods.shift, null, ctl.state.pageId);
      return true;
    }
    const n = ctl.doc.nodes[target];
    // The background of a screen with layers: a drag draws a marquee inside it, a click selects it.
    const onScreenBackground = !mods.meta && n.type === "frame" && !ctl.doc.nodes[n.parent] && hits[0] === target && n.children.length > 0 && !s.selection.includes(target);
    if (onScreenBackground) {
      this.startMarquee(p, client, mods.shift, target, target);
      return true;
    }
    let selection = s.selection;
    let clickSelect: string[] | null = null;
    if (mods.shift) {
      selection = selection.includes(target) ? selection.filter((id) => id !== target) : [...selection, target];
      ctl.select(selection);
      if (!selection.includes(target)) return false;
    } else if (!selection.includes(target)) {
      selection = [target];
      ctl.select(selection);
    } else if (selection.length > 1) clickSelect = [target];
    if (s.readOnly) return false;
    return this.startMove(roots(ctl.doc, selection), p, client, mods.alt, clickSelect);
  }

  private canvasPoint(e: { clientX: number; clientY: number }): Point {
    const r = this.ctl.canvas!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private placeComment(e: PointerEvent, p: Point) {
    const ctl = this.ctl;
    // The deepest layer under the click (the page's own hit test, then the shapes' outlines).
    const hits = ctl.hitsAt(e.clientX, e.clientY).filter((id) => pickable(ctl.doc, id));
    const nodeId = hits[0] ?? ctl.deepestAt(p);
    const local = nodeId ? apply(invert(ctl.worldMatrix(nodeId)), p) : p;
    ctl.store.set({ draftPin: { pageId: ctl.state.pageId, nodeId, x: r2(local.x), y: r2(local.y) }, openComment: null });
  }

  private startMarquee(p: Point, client: Point, additive: boolean, clickSelect: string | null, scope: string) {
    const ctl = this.ctl;
    const list = childrenOf(ctl.doc, scope) ?? [];
    this.drag = { kind: "marquee", p0: p, client0: client, additive, base: ctl.state.selection, candidates: list.filter((id) => pickable(ctl.doc, id)), clickSelect, started: false };
  }

  startMove(ids: string[], p: Point, client: Point, duplicate: boolean, clickSelect: string[] | null): boolean {
    const ctl = this.ctl;
    const doc = ctl.doc;
    const movable = ids.filter((id) => !doc.nodes[id].locked);
    if (!movable.length) return false;
    const starts = movable.map((id) => this.snapshot(id));
    const parent = doc.nodes[movable[0]].parent;
    const sibs = (childrenOf(doc, parent) ?? []).filter((id) => !movable.includes(id) && doc.nodes[id]?.visible && !inFlow(doc.nodes[id], doc.nodes[parent]));
    const parentNode = doc.nodes[parent];
    let flowSiblings: { id: string; mid: number }[] | null = null;
    let flowParentBox: Box | null = null;
    if (starts[0].flow && parentNode?.type === "frame") {
      const row = (parentNode as FrameNode).layout.mode === "row";
      flowSiblings = (childrenOf(doc, parent) ?? [])
        .filter((id) => !movable.includes(id) && inFlow(doc.nodes[id], parentNode))
        .map((id) => {
          const b = ctl.boxOf(id);
          return { id, mid: row ? b.x + b.w / 2 : b.y + b.h / 2 };
        });
      flowParentBox = ctl.worldBox(parent);
    }
    this.drag = {
      kind: "move",
      p0: p,
      client0: client,
      started: false,
      ids: movable,
      starts,
      box0: union(movable.map((id) => ctl.worldBox(id))),
      siblings: sibs.map((id) => ctl.worldBox(id)),
      parentBox: parentNode ? ctl.worldBox(parent) : null,
      duplicate,
      dupIds: Object.fromEntries(movable.map((id) => [id, crypto.randomUUID().replace(/-/g, "").slice(0, 16)])),
      flowSiblings,
      flowParentBox,
      clickSelect,
    };
    return true;
  }

  private startResize(handle: Handle, p: Point): boolean {
    const ctl = this.ctl;
    const doc = ctl.doc;
    const ids = roots(doc, ctl.state.selection);
    const single = ids.length === 1 && doc.nodes[ids[0]].type !== "group" ? this.snapshot(ids[0]) : null;
    // A group resizes its layers; several layers resize as one box.
    const group = ids.length === 1 && doc.nodes[ids[0]].type === "group";
    const targets = group ? (doc.nodes[ids[0]] as { children: string[] }).children : ids;
    const starts = targets.map((id) => this.snapshot(id));
    let siblings: Box[] = [];
    let parentBox: Box | null = null;
    if (single) {
      const parent = doc.nodes[single.id].parent;
      siblings = (childrenOf(doc, parent) ?? []).filter((id) => id !== single.id && doc.nodes[id]?.visible).map((id) => {
        const b = ctl.boxOf(id);
        return b;
      });
      const pn = doc.nodes[parent];
      parentBox = pn ? { x: 0, y: 0, w: ctl.boxOf(parent).w, h: ctl.boxOf(parent).h } : null;
    }
    const parentId = doc.nodes[ids[0]].parent;
    const worldSiblings = single
      ? []
      : (childrenOf(doc, parentId) ?? []).filter((id) => !ids.includes(id) && doc.nodes[id]?.visible && !inFlow(doc.nodes[id], doc.nodes[parentId])).map((id) => ctl.worldBox(id));
    this.drag = {
      kind: "resize",
      handle,
      p0: p,
      starts,
      box0: union(ids.map((id) => ctl.worldBox(id))),
      single,
      siblings,
      parentBox,
      worldSiblings,
      worldParent: !single && doc.nodes[parentId] ? ctl.worldBox(parentId) : null,
      group,
      types: Object.fromEntries(targets.map((id) => [id, doc.nodes[id].type])),
      scale: ctl.state.tool === "scale",
      doc0: doc,
    };
    return true;
  }

  private startRotate(p: Point): boolean {
    const ctl = this.ctl;
    const doc = ctl.doc;
    const ids = roots(doc, ctl.state.selection);
    // Groups do not turn: their layers turn about the same centre.
    const leaves: string[] = [];
    const expand = (id: string) => {
      const n = doc.nodes[id];
      if (n.type === "group") n.children.forEach(expand);
      else leaves.push(id);
    };
    ids.forEach(expand);
    const geo = selectionGeometry(ctl)!;
    const pivot = { x: (geo.corners[0].x + geo.corners[2].x) / 2, y: (geo.corners[0].y + geo.corners[2].y) / 2 };
    this.drag = { kind: "rotate", p0: p, pivot, starts: leaves.map((id) => this.snapshot(id)), single: ids.length === 1 && doc.nodes[ids[0]].type !== "group" };
    return true;
  }

  // --- Move ----------------------------------------------------------------------------------------

  move(e: PointerEvent) {
    const d = this.drag;
    if (!d) return;
    const ctl = this.ctl;
    const p = ctl.toPage(e.clientX, e.clientY);
    const mods: Mods = { shift: e.shiftKey, alt: e.altKey, meta: e.metaKey || e.ctrlKey };
    const threshold = SNAP_PX / this.cam.zoom;
    switch (d.kind) {
      case "pan":
        ctl.setCamera({ ...d.cam0, x: d.cam0.x + e.clientX - d.client0.x, y: d.cam0.y + e.clientY - d.client0.y });
        return;
      case "marquee": {
        if (!d.started && Math.hypot(e.clientX - d.client0.x, e.clientY - d.client0.y) < SLOP) return;
        d.started = true;
        const rect = boxFrom(d.p0, p);
        const hit = d.candidates.filter((id) => intersects(ctl.worldBox(id), rect));
        const selection = d.additive ? [...d.base.filter((id) => !hit.includes(id)), ...hit.filter((id) => !d.base.includes(id))] : hit;
        ctl.store.set({ marquee: rect });
        ctl.select(selection);
        return;
      }
      case "move":
        return this.moveDrag(d, e, p, mods, threshold);
      case "resize":
        return this.resizeDrag(d, p, mods, threshold);
      case "rotate": {
        const delta = rotateAngle(0, d.pivot, d.p0, p, false);
        let turn = delta;
        if (mods.shift) {
          if (d.single) turn = Math.round((d.starts[0].rotation + delta) / 15) * 15 - d.starts[0].rotation;
          else turn = Math.round(delta / 15) * 15;
        }
        const ops: Op[] = d.starts.map((s) => {
          const rotation = normalAngle(Math.round((s.rotation + turn) * 100) / 100);
          if (s.flow) return { op: "update", id: s.id, set: { rotation } };
          const c = apply(s.parentInv, rotateAbout(s.centre, d.pivot, turn));
          return { op: "update", id: s.id, set: { rotation, x: r2(c.x - s.w / 2), y: r2(c.y - s.h / 2) } };
        });
        const shown = normalAngle(Math.round(((d.single ? d.starts[0].rotation : 0) + turn) * 10) / 10);
        ctl.store.set({ sizeLabel: { at: d.pivot, text: `${shown}°` } });
        ctl.preview(ops);
        return;
      }
      case "end": {
        let q = apply(d.parentInv, p);
        if (mods.shift) q = snapDirection(d.other, q);
        const [a, b] = d.end === 0 ? [q, d.other] : [d.other, q];
        const l = lineFromPoints(a, b);
        ctl.store.set({ sizeLabel: { at: p, text: `${Math.round(l.w)} · ${Math.round(l.rotation)}°` } });
        ctl.preview([{ op: "update", id: d.id, set: { x: r2(l.x), y: r2(l.y), w: r2(l.w), rotation: r2(l.rotation) } }]);
        return;
      }
      case "draw": {
        if (!d.started && Math.hypot(e.clientX - d.client0.x, e.clientY - d.client0.y) < SLOP) return;
        d.started = true;
        const node = this.drawnNode(d, p, mods);
        if (node) ctl.preview([{ op: "create", parent: d.parent, node }]);
        return;
      }
    }
  }

  private moveDrag(d: Extract<Drag, { kind: "move" }>, e: PointerEvent, p: Point, mods: Mods, threshold: number) {
    const ctl = this.ctl;
    if (!d.started && Math.hypot(e.clientX - d.client0.x, e.clientY - d.client0.y) < SLOP) return;
    if (!d.started) ctl.history.seal();
    d.started = true;
    let dx = p.x - d.p0.x;
    let dy = p.y - d.p0.y;
    if (mods.shift) ({ x: dx, y: dy } = lockAxis(dx, dy));
    const ops: Op[] = [];
    const duplicate = d.duplicate;
    const idOf = (id: string) => (duplicate ? d.dupIds[id] : id);
    if (duplicate) ops.push(...ctl.duplicateOps(d.ids, 0, 0, d.dupIds).ops);

    // In an auto-layout frame and still over it: reorder.
    if (d.flowSiblings && d.flowParentBox && pointIn(d.flowParentBox, p, 12 / this.cam.zoom)) {
      const parent = d.starts[0].parent;
      const parentNode = ctl.doc.nodes[parent] as FrameNode | undefined;
      const local = apply(d.starts[0].parentInv, p);
      const along = parentNode?.layout.mode === "row" ? local.x : local.y;
      const index = d.flowSiblings.filter((s) => s.mid < along).length;
      const before = d.flowSiblings[index - 1]?.id;
      // The index in the parent's full list once the moved layers are out of it.
      const list = (childrenOf(ctl.sync.view, parent) ?? []).filter((c) => !d.ids.includes(c));
      const at = before ? list.indexOf(before) + 1 : 0;
      d.ids.forEach((id, i) => ops.push({ op: "move", id: idOf(id), parent, index: at + i }));
      ctl.store.set({ guides: [], gaps: [], sizeLabel: null });
      ctl.preview(ops);
      return;
    }

    // Snap the moved box to its neighbours (not while a whole screen is taken into another frame).
    const moved = { ...d.box0, x: d.box0.x + dx, y: d.box0.y + dy };
    const snap = snapMove(moved, d.siblings, d.parentBox, threshold);
    dx += snap.dx;
    dy += snap.dy;
    ctl.store.set({ guides: snap.guides, gaps: snap.gaps, sizeLabel: null });

    const topFrame = d.ids.some((id) => ctl.doc.nodes[id]?.type === "frame" && !ctl.sync.view.nodes[ctl.sync.view.nodes[id]?.parent ?? ""]);
    const drop = topFrame ? null : ctl.dropParent(e.clientX, e.clientY, [...d.ids, ...Object.values(d.dupIds)]);
    for (const s of d.starts) {
      const id = idOf(s.id);
      const centre = { x: s.centre.x + dx, y: s.centre.y + dy };
      const target = drop && drop !== s.parent && !isWithin(ctl.sync.view, drop, s.id) ? drop : s.parent;
      if (target === s.parent && !s.flow) {
        const c = apply(s.parentInv, centre);
        ops.push({ op: "update", id, set: { x: s.rotation ? r2(c.x - s.w / 2) : px(c.x - s.w / 2), y: s.rotation ? r2(c.y - s.h / 2) : px(c.y - s.h / 2) } });
        continue;
      }
      if (target === s.parent && s.flow) continue;
      // Into another frame (or onto the page): keep its place on screen.
      const tNode = ctl.sync.view.nodes[target];
      const inv = tNode ? invert(ctl.worldMatrix(target)) : ([1, 0, 0, 1, 0, 0] as Mat);
      const c = apply(inv, centre);
      ops.push({ op: "move", id, parent: target });
      // Keep its angle on screen when the old and new parents turn differently.
      const turn = normalAngle(s.rotation + angleOf(invert(s.parentInv)) - angleOf(tNode ? ctl.worldMatrix(target) : IDENTITY));
      ops.push({ op: "update", id, set: { x: px(c.x - s.w / 2), y: px(c.y - s.h / 2), ...(Math.abs(turn - s.rotation) > 0.01 ? { rotation: r2(turn) } : {}), w: r2(s.w), ...(ctl.doc.nodes[s.id]?.type === "line" ? {} : { h: r2(s.h) }), ...(s.flow ? { sizing: { h: "fixed", v: "fixed" } } : {}) } });
    }
    ctl.preview(ops);
  }

  private resizeDrag(d: Extract<Drag, { kind: "resize" }>, p: Point, mods: Mods, threshold: number) {
    const ctl = this.ctl;
    const ops: Op[] = [];
    const { hx, hy } = handleDir(d.handle);
    // The Scale tool keeps the ratio, as Shift does.
    const keepRatio = mods.shift || d.scale;
    if (d.single) {
      const s = d.single;
      const pp0 = apply(s.parentInv, d.p0);
      const pp = apply(s.parentInv, p);
      const start = { x: s.x, y: s.y, w: s.w, h: s.h };
      let nb = resizeBox(start, s.rotation, d.handle, pp0, pp, { shift: keepRatio, alt: mods.alt });
      let guides: { x1: number; y1: number; x2: number; y2: number }[] = [];
      if (!s.rotation && !mods.alt && !keepRatio && !s.flow) {
        const r = snapResize(nb, { left: hx === -1, right: hx === 1, top: hy === -1, bottom: hy === 1 }, d.siblings, d.parentBox, threshold);
        nb = r.box;
        guides = r.guides;
      }
      const pm = invert(s.parentInv);
      ctl.store.set({
        guides: guides.map((g) => {
          const a = apply(pm, { x: g.x1, y: g.y1 });
          const b = apply(pm, { x: g.x2, y: g.y2 });
          return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
        }),
        gaps: [],
        sizeLabel: { at: p, text: `${Math.round(nb.w)} × ${Math.round(nb.h)}` },
      });
      const n = d.doc0.nodes[s.id];
      const exact = !!s.rotation;
      const round = (v: number) => (exact ? r2(v) : px(v));
      if (d.scale) {
        const k = start.w ? nb.w / start.w : start.h ? nb.h / start.h : 1;
        const set: Record<string, unknown> = { ...scaledProps({ ...n, w: s.w, h: s.h } as typeof n, k), w: r2(nb.w), ...fillToFixed(n) };
        if (n.type !== "line") set.h = r2(nb.h);
        if (!s.flow) Object.assign(set, { x: r2(nb.x), y: r2(nb.y) });
        ctl.preview([{ op: "update", id: s.id, set }, ...scaleInsideOps(d.doc0, s.id, k)]);
        ctl.store.set({ sizeLabel: { at: p, text: `${Math.round(k * 100)}%` } });
        return;
      }
      const set: Record<string, unknown> = { w: round(nb.w), h: round(nb.h) };
      if (!s.flow) Object.assign(set, { x: round(nb.x), y: round(nb.y) });
      const sizing = { ...n.sizing };
      if (hx) sizing.h = "fixed";
      if (hy) sizing.v = "fixed";
      if (sizing.h !== n.sizing.h || sizing.v !== n.sizing.v) set.sizing = sizing;
      if (n.type === "text" && !hy && !s.flow) {
        // Text resized sideways wraps at the new width and keeps fitting its words in height.
        delete set.h;
        set.sizing = { h: "fixed", v: n.sizing.v === "fixed" ? "fixed" : "hug" };
      }
      ops.push({ op: "update", id: s.id, set });
      ctl.preview(ops);
      return;
    }
    // A group or several layers: one axis-aligned box, snapped to its neighbours.
    let nb = resizeBox(d.box0, 0, d.handle, d.p0, p, { shift: keepRatio, alt: mods.alt });
    let guides: { x1: number; y1: number; x2: number; y2: number }[] = [];
    if (!keepRatio && !mods.alt) {
      const r = snapResize(nb, { left: hx === -1, right: hx === 1, top: hy === -1, bottom: hy === 1 }, d.worldSiblings, d.worldParent, threshold);
      nb = r.box;
      guides = r.guides;
    }
    const sx = d.box0.w ? nb.w / d.box0.w : 1;
    const sy = d.box0.h ? nb.h / d.box0.h : 1;
    for (const s of d.starts) {
      const n = d.doc0.nodes[s.id];
      const turned = Math.abs(Math.sin((s.rotation * Math.PI) / 180)) > Math.abs(Math.cos((s.rotation * Math.PI) / 180));
      const w = Math.max(1, s.w * (turned ? sy : sx));
      const h = d.types[s.id] === "line" ? 0 : Math.max(1, s.h * (turned ? sx : sy));
      const c = { x: nb.x + (s.centre.x - d.box0.x) * sx, y: nb.y + (s.centre.y - d.box0.y) * sy };
      const local = apply(s.parentInv, c);
      const set: Record<string, unknown> = d.scale && n ? scaledProps({ ...n, w: s.w, h: s.h } as typeof n, sx) : {};
      Object.assign(set, { w: r2(w), x: r2(local.x - w / 2), y: r2(local.y - h / 2) });
      if (d.types[s.id] !== "line") set.h = r2(h);
      if (n && !d.scale && (n.sizing.h !== "fixed" || n.sizing.v !== "fixed")) set.sizing = { h: "fixed", v: "fixed" };
      if (n && d.scale) Object.assign(set, fillToFixed(n));
      ops.push({ op: "update", id: s.id, set });
      if (d.scale) ops.push(...scaleInsideOps(d.doc0, s.id, sx));
    }
    ctl.store.set({ guides, gaps: [], sizeLabel: { at: p, text: d.scale ? `${Math.round(sx * 100)}%` : `${Math.round(nb.w)} × ${Math.round(nb.h)}` } });
    ctl.preview(ops);
  }

  private drawnNode(d: Extract<Drag, { kind: "draw" }>, p: Point, mods: Mods): NodeInput | null {
    const ctl = this.ctl;
    if (d.tool === "line") {
      const end = mods.shift ? snapDirection(d.p0, p) : p;
      const a = apply(d.parentInv, d.p0);
      const b = apply(d.parentInv, end);
      const l = lineFromPoints(a, b);
      ctl.store.set({ sizeLabel: { at: p, text: `${Math.round(l.w)}` } });
      return { id: d.id, type: "line", x: r2(l.x), y: r2(l.y), w: r2(l.w), rotation: r2(l.rotation) };
    }
    const box = drawBox(d.p0, p, { shift: mods.shift, alt: mods.alt });
    const tl = apply(d.parentInv, { x: box.x, y: box.y });
    ctl.store.set({ sizeLabel: { at: { x: box.x + box.w / 2, y: box.y + box.h }, text: `${Math.round(box.w)} × ${Math.round(box.h)}` } });
    if (d.tool === "text") return null;
    const node: NodeInput = { id: d.id, type: d.tool, x: px(tl.x), y: px(tl.y), w: Math.max(1, px(box.w)), h: Math.max(1, px(box.h)) };
    return node;
  }

  // --- End -----------------------------------------------------------------------------------------

  up(e: PointerEvent) {
    const d = this.drag;
    this.drag = null;
    const ctl = this.ctl;
    ctl.store.set({ guides: [], gaps: [], marquee: null, sizeLabel: null });
    if (!d) return;
    const p = ctl.toPage(e.clientX, e.clientY);
    switch (d.kind) {
      case "pan":
        return;
      case "marquee":
        if (!d.started) {
          if (d.clickSelect) ctl.select(d.additive ? toggle(d.base, d.clickSelect) : [d.clickSelect]);
          else if (!d.additive) ctl.select([]);
        }
        return;
      case "move": {
        if (!d.started) {
          ctl.preview(null);
          if (d.clickSelect) ctl.select(d.clickSelect);
          return;
        }
        const ops = this.pendingOps();
        ctl.commit(ops, { select: d.duplicate ? d.ids.map((id) => d.dupIds[id]) : ctl.state.selection });
        return;
      }
      case "resize":
      case "rotate":
      case "end":
        ctl.commit(this.pendingOps(), { select: ctl.state.selection });
        return;
      case "draw":
        return this.finishDraw(d, p, { shift: e.shiftKey, alt: e.altKey, meta: false });
    }
  }

  /** The gesture's ops as shown (the controller keeps them while previewing). */
  private pendingOps(): Op[] {
    return this.ctl.previewOps();
  }

  private finishDraw(d: Extract<Drag, { kind: "draw" }>, p: Point, mods: Mods) {
    const ctl = this.ctl;
    if (d.tool === "text") {
      ctl.preview(null);
      const at = apply(d.parentInv, d.started ? { x: Math.min(d.p0.x, p.x), y: Math.min(d.p0.y, p.y) } : d.p0);
      const width = d.started ? Math.abs(p.x - d.p0.x) : null;
      ctl.startNewText(d.parent, at, width && width > 8 ? width : null);
      return;
    }
    let node: NodeInput | null;
    if (d.started) node = this.drawnNode(d, p, mods);
    else {
      const at = apply(d.parentInv, d.p0);
      if (d.tool === "frame") {
        const device = deviceById(ctl.state.framePreset) ?? deviceById("iphone-16")!;
        node = { id: d.id, type: "frame", name: device.name, x: px(at.x), y: px(at.y), w: device.w, h: device.h };
      } else if (d.tool === "line") node = { id: d.id, type: "line", x: px(at.x), y: px(at.y), w: 120 };
      else node = { id: d.id, type: d.tool, x: px(at.x - 50), y: px(at.y - 50), w: 100, h: 100 };
    }
    ctl.store.set({ sizeLabel: null });
    if (!node) return ctl.preview(null);
    ctl.commit([{ op: "create", parent: d.parent, node }], { select: [d.id] });
    ctl.store.set({ tool: "move" });
  }

  cancel() {
    if (!this.drag) return;
    this.drag = null;
    this.ctl.store.set({ guides: [], gaps: [], marquee: null, sizeLabel: null });
    this.ctl.preview(null);
  }

  // --- Double-click ------------------------------------------------------------------------------

  doubleClick(e: { clientX: number; clientY: number; metaKey: boolean }) {
    const ctl = this.ctl;
    const s = ctl.state;
    if (!selects(s.tool)) return;
    const hits = ctl.hitsAt(e.clientX, e.clientY);
    const sel = s.selection;
    if (sel.length === 1) {
      const n = ctl.doc.nodes[sel[0]];
      if (n?.type === "text" && hits.includes(n.id)) return ctl.startTextEdit(n.id);
      const inner = enterTarget(ctl.doc, sel[0], hits);
      if (inner) {
        ctl.select([inner]);
        return;
      }
    }
    const target = pick(ctl.doc, hits, { selection: sel, entered: null, deep: e.metaKey });
    if (target && ctl.doc.nodes[target]?.type === "text") ctl.startTextEdit(target);
  }

  /** The handle or layer under an idle pointer (for the hover outline). */
  hover(e: PointerEvent): string | null {
    const ctl = this.ctl;
    if (!selects(ctl.state.tool) && ctl.state.tool !== "comment") return null;
    const hits = ctl.hitsAt(e.clientX, e.clientY);
    if (ctl.state.tool === "comment") return hits.find((id) => pickable(ctl.doc, id)) ?? null;
    return pick(ctl.doc, hits, { selection: ctl.state.selection, entered: null, deep: e.metaKey || e.ctrlKey });
  }
}

function toggle(list: string[], id: string) {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

function pointIn(b: Box, p: Point, pad: number) {
  return p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
}
