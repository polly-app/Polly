// The design editor's controller: owns the store, the live sync with the backend, undo history,
// the layer elements on the canvas (for measured boxes and hit tests) and every editing command
// the keyboard, the toolbar and the panels call. Gestures (drag, resize, draw) live in
// `gestures.ts` and end in `commit`.

import { applyOps, boundsInParent, childrenOf, inverseOps, isWithin, OpError, pageOf, randomId, same } from "../../shared/design/ops";
import { DEVICES } from "../../shared/design/presets";
import { inFlow } from "../../shared/design/style";
import type { Author, DesignDoc, DesignNode, FrameNode, NodeInput, Op, ParentNode, Reference } from "../../shared/design/types";
import { agentColor, cursorTarget, easeInOut, revealPlan, screenOf } from "./agents";
import { type Camera, clampZoom, fitBox, stepZoom, toWorld, zoomAt } from "./camera";
import { copyPayload, nodeInput, parsePayload, pasteOps, payloadBox, serialize, textNode, type ClipPayload } from "./clipboard";
import type { DesignApi, DesignComment, DesignEvent, ExportFormat } from "./designApi";
import { DesignError } from "./designError";
import { flipOps } from "./flip";
import { apply, type Box, type BoxOf, boundsOf, invert, type Mat, type Point, rotate, union, worldCorners, worldMatrix as worldMatrixOf } from "./geom";
import { History, mergeKey } from "./history";
import { isContainer, pickable, roots } from "./hit";
import { exportName, fileKind, fitSize, importDocOps, readDesignJson, svgSize, svgToVector } from "./importExport";
import { insidePolygon } from "./selection";
import { exportSvg } from "./svgExport";
import { svgToLayers, withAssets } from "./svgImport";
import { initialState, Store, type DraftPin, type Tool } from "./store";
import { fillToFixed, localToParent, scaledProps, scaleInsideOps } from "./transform";
import { materialize, SyncState, type Outcome } from "./sync";

const ZERO: Box = { x: 0, y: 0, w: 0, h: 0 };
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export { agentColor };

/** Whether the person asked for less motion (cursors jump, new layers appear at once). */
export const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export type CommitOptions = {
  /** Edits with the same key within 1.5 s merge into one undo step. */
  key?: string | null;
  /** The selection afterwards (temporary ids allowed). */
  select?: string[];
  /** False: not an undo step (the gesture recorded elsewhere). */
  record?: boolean;
};

export class Controller {
  store: Store;
  sync = new SyncState(initialState(false).doc, 0);
  history = new History();
  elements = new Map<string, HTMLElement>();
  canvas: HTMLElement | null = null;
  world: HTMLElement | null = null;
  /** Ops of the gesture under way, drawn over the file but not sent. */
  private gesture: Op[] | null = null;
  /** A text layer being written with the Text tool: created when the writing ends with words. */
  private textDraft: { op: Extract<Op, { op: "create" }>; id: string } | null = null;
  private sent = new Set<string>();
  private pumping = false;
  private gapTimer: ReturnType<typeof setTimeout> | null = null;
  private assetUrls = new Map<string, string>();
  private assetLoading = new Set<string>();
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private moveTimer: ReturnType<typeof setTimeout> | null = null;
  private flashKey = 0;
  private revealTimers: ReturnType<typeof setTimeout>[] = [];
  private revealToken = 0;
  /** An agent batch that made the file reload: shown once the file is back. */
  private agentAfterReload: { by: Author; before: DesignDoc } | null = null;
  /** An agent's sticker portrait (an avatar id), when the office knows it. */
  avatarOf: ((by: Author) => string | undefined) | null = null;
  private disposed = false;
  /** The last copied layers, for when the system clipboard is not available. */
  clip: ClipPayload | null = null;

  constructor(
    readonly api: DesignApi,
    readonly itemId: string,
    readonly deptId: string,
    readOnly: boolean,
  ) {
    this.store = new Store(initialState(readOnly));
  }

  get state() {
    return this.store.state;
  }
  get doc(): DesignDoc {
    return this.store.state.doc;
  }

  // --- Life ----------------------------------------------------------------------------------------

  start(): () => void {
    this.disposed = false;
    const stop = this.api.subscribe(
      (e) => this.onEvent(e),
      () => {
        this.store.set({ connected: true });
        // Catch up on anything missed while the stream was down.
        if (this.state.status === "ready" && !this.sync.pending.length) void this.reload(true);
      },
      () => this.store.set({ connected: false }),
    );
    void this.load();
    void this.loadComments();
    return () => {
      this.disposed = true;
      stop();
      if (this.gapTimer) clearTimeout(this.gapTimer);
      if (this.noticeTimer) clearTimeout(this.noticeTimer);
    };
  }

  private async load() {
    try {
      const file = await this.api.load(this.itemId);
      if (this.disposed) return;
      this.sync.reset(file.doc, file.rev);
      const pageId = file.doc.pages[0]?.id ?? "page-1";
      this.store.set((s) => ({ status: "ready", pageId, readOnly: s.readOnly || file.readOnly }));
      this.redraw();
    } catch (e) {
      this.store.set({ status: "failed", failure: e instanceof Error ? e.message : "The design could not be opened." });
    }
  }

  async reload(quiet = false) {
    try {
      const file = await this.api.load(this.itemId);
      if (this.disposed) return;
      const pending = this.agentAfterReload;
      this.agentAfterReload = null;
      this.sync.reset(file.doc, file.rev);
      if (pending) this.agentWorked(pending.by, pending.before, file.doc);
      this.sent.clear();
      this.gesture = null;
      if (!file.doc.pages.some((p) => p.id === this.state.pageId)) this.store.set({ pageId: file.doc.pages[0].id });
      this.redraw();
      if (!quiet) this.notice("The file was reloaded.");
    } catch {
      this.notice("The file could not be reloaded. Check the connection.");
    }
  }

  async loadComments() {
    try {
      const list = await this.api.comments(this.itemId);
      if (!this.disposed) this.store.set({ comments: list });
    } catch {
      /* comments are optional */
    }
  }

  // --- Drawing state ---------------------------------------------------------------------------------

  /** Puts the file (plus the gesture) on screen and keeps the selection to layers that exist. */
  redraw(patch: Partial<typeof this.state> = {}) {
    let doc = this.sync.view;
    const ops = [...(this.textDraft ? [this.textDraft.op] : []), ...(this.gesture ?? [])];
    if (ops.length) {
      try {
        doc = applyOps(doc, ops).doc;
      } catch {
        this.gesture = null;
        if (this.textDraft) {
          try {
            doc = applyOps(this.sync.view, [this.textDraft.op]).doc;
          } catch {
            this.textDraft = null;
          }
        }
      }
    }
    const selection = (patch.selection ?? this.state.selection).filter((id) => doc.nodes[id]);
    const editingText = patch.editingText !== undefined ? patch.editingText : this.state.editingText;
    this.store.set({
      ...patch,
      doc,
      selection: sameList(selection, this.state.selection) ? this.state.selection : selection,
      editingText: editingText && doc.nodes[editingText] ? editingText : null,
      canUndo: this.history.canUndo(),
      canRedo: this.history.canRedo(),
    });
  }

  notice(text: string) {
    this.store.set({ notice: { text, key: Date.now() } });
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.store.set({ notice: null }), 4200);
  }

  // --- Editing -------------------------------------------------------------------------------------

  /** Draws a gesture's ops over the file without sending them (null ends the preview). */
  preview(ops: Op[] | null) {
    this.gesture = ops && ops.length ? ops : null;
    this.redraw();
  }

  /** The ops of the gesture being previewed. */
  previewOps(): Op[] {
    return this.gesture ?? [];
  }

  /** Applies a batch now and sends it. Answers the real ids for temporary ones, or null if refused. */
  commit(ops: Op[], opts: CommitOptions = {}): Record<string, string> | null {
    if (this.state.readOnly) {
      this.gesture = null;
      this.redraw();
      this.notice("This version is read only.");
      return null;
    }
    if (!ops.length) {
      this.gesture = null;
      this.redraw();
      return {};
    }
    const { ops: real, ids } = materialize(ops);
    const before = this.sync.view;
    try {
      this.sync.local({ batchId: randomId(), ops: real });
    } catch (e) {
      if (!(e instanceof OpError)) throw e;
      this.gesture = null;
      this.redraw();
      this.notice(sentence(e.message));
      return null;
    }
    if (opts.record !== false) this.history.record(inverseOps(before, this.sync.view), opts.key ?? null, Date.now());
    this.gesture = null;
    this.redraw(opts.select ? { selection: opts.select.map((id) => ids[id] ?? id) } : {});
    void this.pump();
    return ids;
  }

  private async pump() {
    if (this.pumping) return;
    const next = this.sync.nextToSend(this.sent);
    if (!next) return;
    this.pumping = true;
    this.sent.add(next.batchId);
    try {
      const answer = await this.api.send(this.itemId, this.sync.rev, next.batchId, next.ops);
      this.handle(this.sync.acked(next.batchId, answer.rev));
    } catch (e) {
      const out = this.sync.refused(next.batchId);
      this.notice(e instanceof DesignError && e.status === 422 ? `That change was refused: ${sentence(e.message)}` : "The change could not be saved, so the file was reloaded.");
      this.handle(out);
    } finally {
      this.pumping = false;
      if (!this.disposed) void this.pump();
    }
  }

  private handle(out: Outcome) {
    if (out.dropped.length && !out.reload) this.notice("A change of yours clashed with someone else's edit and was taken back.");
    if (out.reload) {
      void this.reload(true);
      return;
    }
    if (out.changed) this.redraw();
    if (this.sync.gap() && !this.gapTimer) {
      this.gapTimer = setTimeout(() => {
        this.gapTimer = null;
        if (this.sync.gap()) void this.reload(true);
      }, 1500);
    }
  }

  private onEvent(e: DesignEvent) {
    if (this.disposed) return;
    switch (e.type) {
      case "design.ops": {
        if (e.itemId !== this.itemId) return;
        const own = this.sent.has(e.batchId);
        const before = this.sync.view;
        const out = this.sync.remote(e);
        // Before drawing: an agent's many new layers start hidden and appear one after another.
        if (!own && e.by.kind === "agent") {
          if (out.reload) this.agentAfterReload = { by: e.by, before };
          else this.agentWorked(e.by, before, this.sync.view);
        }
        this.handle(out);
        if (!own) {
          this.flash(touched(e.ops), e.by.kind === "agent" ? agentColor(e.by.id) : "#0e7490");
          if (e.by.kind === "agent") this.store.set((s) => ({ presence: { ...s.presence, [e.by.id]: { by: e.by, text: s.presence[e.by.id]?.text ?? "", at: Date.now() } } }));
        }
        return;
      }
      case "design.presence": {
        if (e.itemId !== this.itemId) return;
        this.store.set((s) => {
          const presence = { ...s.presence };
          if (e.text) presence[e.by.id] = { by: e.by, text: e.text, at: Date.now() };
          else delete presence[e.by.id];
          // A working agent's cursor stays awake.
          const c = s.cursors[e.by.id];
          return { presence, ...(c && e.text ? { cursors: { ...s.cursors, [e.by.id]: { ...c, at: Date.now() } } } : {}) };
        });
        return;
      }
      case "design.comment":
        if (e.comment.itemId === this.itemId) this.upsertComment(e.comment);
        return;
      case "design.comment.removed":
        if (e.itemId === this.itemId) this.store.set((s) => ({ comments: s.comments.filter((c) => c.id !== e.id), openComment: s.openComment === e.id ? null : s.openComment }));
        return;
    }
  }

  /**
   * An agent's batch arrived: mark the screens it works on, move its cursor there, and when it
   * added many layers at once, let them appear section by section with the cursor along.
   */
  private agentWorked(by: Author, before: DesignDoc, doc: DesignDoc) {
    const now = Date.now();
    // What changed, by comparing the file before and after (ids from the backend, whatever the
    // batch said): new layers, and the deepest changed ones.
    const created = Object.keys(doc.nodes).filter((id) => !before.nodes[id]);
    const changedAll = Object.keys(doc.nodes).filter((id) => before.nodes[id] && before.nodes[id] !== doc.nodes[id] && !same(before.nodes[id], doc.nodes[id]));
    const moved = new Set([...created, ...changedAll]);
    const ids = changedAll.filter((id) => !(doc.nodes[id].type === "frame" || doc.nodes[id].type === "group") || !(doc.nodes[id] as ParentNode).children.some((c) => moved.has(c)));
    if (!ids.length && !created.length) return;
    const work = { ...this.state.work };
    for (const id of [...ids, ...created]) {
      const top = screenOf(doc, id);
      if (top && doc.nodes[top]?.type === "frame") work[top] = { agentId: by.id, at: now };
    }
    // A newer batch finishes the reveal under way.
    this.revealTimers.forEach(clearTimeout);
    this.revealTimers = [];
    const token = ++this.revealToken;
    const plan = reducedMotion() ? [] : revealPlan(doc, created);
    this.store.set({ work, reveal: plan.length ? Object.fromEntries(plan.map((p) => [p.id, p.at])) : null });
    const aim = (list: string[]) => {
      if (this.disposed || token !== this.revealToken) return;
      const target = cursorTarget(list.filter((id) => this.doc.nodes[id]).map((id) => this.worldBox(id)));
      if (target) this.store.set((s) => ({ cursors: { ...s.cursors, [by.id]: { by, target, at: Date.now() } } }));
    };
    if (plan.length) {
      // The cursor visits each new section as it appears.
      const sections = plan.filter((p) => !created.includes(doc.nodes[p.id]?.parent ?? ""));
      for (const s of sections.slice(0, 12)) this.revealTimers.push(setTimeout(() => aim([s.id]), s.at));
      const end = plan[plan.length - 1].at + 600;
      this.revealTimers.push(setTimeout(() => token === this.revealToken && this.store.set({ reveal: null }), end));
    } else requestAnimationFrame(() => aim(ids.length ? ids : created));
    // A new screen out of view: bring it into view, unless the user moved the view lately.
    const newScreens = created.filter((id) => doc.nodes[id]?.type === "frame" && !doc.nodes[doc.nodes[id].parent] && pageOf(doc, id)?.id === this.state.pageId);
    if (newScreens.length && now - this.userCameraAt > 8000 && this.state.status === "ready")
      requestAnimationFrame(() => {
        const v = this.viewport();
        const c = this.state.camera;
        const seen = newScreens.every((id) => {
          const b = this.worldBox(id);
          return b.x * c.zoom + c.x >= 0 && (b.x + b.w) * c.zoom + c.x <= v.w;
        });
        const box = this.pageBox();
        if (!seen && box) this.glideCamera(fitBox(box, v.w, v.h, 72, 1));
      });
    // Forget a cursor once it has faded.
    setTimeout(() => {
      const c = this.state.cursors[by.id];
      if (c && Date.now() - c.at >= 6000) this.store.set((s) => {
        const cursors = { ...s.cursors };
        delete cursors[by.id];
        return { cursors };
      });
    }, 6600);
  }

  private flash(ids: string[], color: string) {
    const live = ids.filter((id) => this.sync.view.nodes[id]);
    if (!live.length) return;
    const key = ++this.flashKey;
    this.store.set((s) => ({ flashes: [...s.flashes, { ids: live, color, until: Date.now() + 1500, key }] }));
    setTimeout(() => this.store.set((s) => ({ flashes: s.flashes.filter((f) => f.key !== key) })), 1500);
  }

  // --- Undo -----------------------------------------------------------------------------------------

  undo = () => this.step("undo");
  redo = () => this.step("redo");

  private step(dir: "undo" | "redo") {
    if (this.state.readOnly) return;
    this.endTextIfAny();
    const r = this.history.take(dir, this.sync.view);
    if (!r) return;
    if (r.skipped) this.notice(r.ops.length ? `Skipped ${r.skipped === 1 ? "a step" : `${r.skipped} steps`} whose layers are gone.` : `Nothing to ${dir}: those layers are gone.`);
    if (!r.ops.length) {
      this.redraw();
      return;
    }
    const before = this.sync.view;
    try {
      this.sync.local({ batchId: randomId(), ops: r.ops });
    } catch (e) {
      if (!(e instanceof OpError)) throw e;
      this.notice(`Could not ${dir}: ${sentence(e.message)}`);
      return;
    }
    this.history.pushOpposite(dir, inverseOps(before, this.sync.view), Date.now());
    // Select what the step touched, when it is on this page.
    const ids = touched(r.ops).filter((id) => this.sync.view.nodes[id] && pageOf(this.sync.view, id)?.id === this.state.pageId);
    this.redraw(ids.length ? { selection: roots(this.sync.view, ids) } : {});
    void this.pump();
  }

  // --- Layers on the canvas ----------------------------------------------------------------------

  register(id: string, el: HTMLElement | null) {
    if (el) this.elements.set(id, el);
    else this.elements.delete(id);
  }

  /** A layer's box in its parent's space: from the file, or measured where layout decides it. */
  boxOf: BoxOf = (id) => {
    const doc = this.doc;
    const n = doc.nodes[id];
    if (!n) return ZERO;
    const el = this.elements.get(id);
    let { x, y, w, h } = n;
    if (el && el.isConnected && el.offsetParent) {
      if (inFlow(n, doc.nodes[n.parent])) {
        x = el.offsetLeft;
        y = el.offsetTop;
      }
      if (n.sizing.h !== "fixed" || n.type === "text") w = el.offsetWidth;
      if (n.type !== "line" && (n.sizing.v !== "fixed" || n.type === "text")) h = el.offsetHeight;
    }
    return { x, y, w, h };
  };

  worldMatrix = (id: string): Mat => worldMatrixOf(this.doc, id, this.boxOf);
  parentMatrix = (id: string): Mat => {
    const p = this.doc.nodes[id]?.parent;
    return p && this.doc.nodes[p] ? this.worldMatrix(p) : [1, 0, 0, 1, 0, 0];
  };
  corners = (id: string): Point[] => worldCorners(this.doc, id, this.boxOf);
  worldBox = (id: string): Box => boundsOf(this.corners(id));
  /** A layer's centre on the page. */
  worldCentre = (id: string): Point => {
    const b = this.boxOf(id);
    return apply(this.worldMatrix(id), { x: b.w / 2, y: b.h / 2 });
  };

  /** Layer ids under a screen point, topmost first (current page only). */
  hitsAt(clientX: number, clientY: number): string[] {
    const out: string[] = [];
    if (!this.world) return out;
    for (const el of document.elementsFromPoint(clientX, clientY)) {
      if (!this.world.contains(el)) continue;
      const host = (el as HTMLElement).closest?.("[data-id]") as HTMLElement | null;
      const id = host?.dataset.id;
      if (id && !out.includes(id) && this.doc.nodes[id]) out.push(id);
    }
    return out;
  }

  /** The page point under a screen point. */
  toPage(clientX: number, clientY: number): Point {
    const r = this.canvas?.getBoundingClientRect();
    return toWorld(this.state.camera, { x: clientX - (r?.left ?? 0), y: clientY - (r?.top ?? 0) });
  }

  /** The deepest frame under a page point that new layers can go into, else the page. */
  dropParent(clientX: number, clientY: number, skip: readonly string[] = []): string {
    const doc = this.doc;
    for (const id of this.hitsAt(clientX, clientY)) {
      for (let at: string | undefined = id; at && doc.nodes[at]; at = doc.nodes[at].parent) {
        const n = doc.nodes[at];
        if (skip.some((s) => isWithin(doc, at!, s))) continue;
        if (n.type === "frame" && pickable(doc, at)) return at;
      }
    }
    return this.state.pageId;
  }

  /** Where a page point is in a parent's space (the page itself: unchanged). */
  toParent(parent: string, p: Point): Point {
    return this.doc.nodes[parent] ? apply(invert(this.worldMatrix(parent)), p) : p;
  }

  /** The deepest visible, unlocked layer whose shape holds a page point (inside clipping frames only). */
  deepestAt(p: Point): string | null {
    const doc = this.doc;
    const page = doc.pages.find((pg) => pg.id === this.state.pageId);
    let found: string | null = null;
    const visit = (id: string) => {
      const n = doc.nodes[id];
      if (!n || !n.visible || n.locked) return;
      const inside = insidePolygon(this.corners(id), p);
      if (inside) found = id;
      if (n.type === "frame" || n.type === "group") {
        if (n.type === "frame" && n.clip && !inside) return;
        n.children.forEach(visit);
      }
    };
    page?.children.forEach(visit);
    return found;
  }

  /** The x and y that put a layer of size w x h with its centre at a page point, in `parent`. */
  placeAt(parent: string, worldCentre: Point, w: number, h: number): Point {
    const c = this.toParent(parent, worldCentre);
    return { x: r2(c.x - w / 2), y: r2(c.y - h / 2) };
  }

  // --- Selection and tools -----------------------------------------------------------------------

  select(ids: string[]) {
    this.redraw({ selection: ids, renaming: null });
  }

  setTool(tool: Tool) {
    this.endTextIfAny();
    if (tool !== "move" && tool !== "hand" && tool !== "scale" && this.state.readOnly && tool !== "comment") {
      this.notice("This version is read only.");
      return;
    }
    this.store.set({ tool, draftPin: null });
  }

  setPage(pageId: string) {
    this.endTextIfAny();
    this.store.set({ pageId, selection: [], hover: null });
    requestAnimationFrame(() => this.fitAll());
  }

  // --- Camera -------------------------------------------------------------------------------------

  viewport(): { w: number; h: number } {
    return { w: this.canvas?.clientWidth || 1200, h: this.canvas?.clientHeight || 800 };
  }

  /** When the user last moved the view themselves (agents' new screens may bring it along after). */
  userCameraAt = 0;
  private cameraAnim = 0;

  setCamera(camera: Camera, byUser = true) {
    if (byUser) {
      this.userCameraAt = Date.now();
      cancelAnimationFrame(this.cameraAnim);
    }
    this.store.set({ camera, moving: true });
    if (this.moveTimer) clearTimeout(this.moveTimer);
    this.moveTimer = setTimeout(() => this.store.set({ moving: false }), 160);
  }

  zoomTo(zoom: number, at?: Point) {
    const v = this.viewport();
    this.setCamera(zoomAt(this.state.camera, at ?? { x: v.w / 2, y: v.h / 2 }, clampZoom(zoom)));
  }
  zoomStep(dir: 1 | -1) {
    this.zoomTo(stepZoom(this.state.camera.zoom, dir));
  }

  pageBox(): Box | null {
    const page = this.doc.pages.find((p) => p.id === this.state.pageId);
    if (!page?.children.length) return null;
    return union(page.children.filter((id) => this.doc.nodes[id]?.visible).map((id) => this.worldBox(id)));
  }

  fitAll() {
    const box = this.pageBox();
    const v = this.viewport();
    this.setCamera(box ? fitBox(box, v.w, v.h, 72, 1) : { x: v.w / 2, y: v.h / 2, zoom: 1 }, false);
  }

  /** Eases the view to `to` (instantly with reduced motion); a user's own move stops it. */
  glideCamera(to: Camera, ms = 600) {
    cancelAnimationFrame(this.cameraAnim);
    const from = this.state.camera;
    if (reducedMotion()) return this.setCamera(to, false);
    const start = performance.now();
    const step = (t: number) => {
      const k = easeInOut(Math.min(1, (t - start) / ms));
      // Zoom moves in ratio, the offset in line with it.
      const zoom = from.zoom * (to.zoom / from.zoom) ** k;
      this.setCamera({ zoom, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }, false);
      if (k < 1) this.cameraAnim = requestAnimationFrame(step);
    };
    this.cameraAnim = requestAnimationFrame(step);
  }

  fitSelection() {
    const sel = this.state.selection;
    if (!sel.length) return this.fitAll();
    const v = this.viewport();
    this.setCamera(fitBox(union(sel.map((id) => this.worldBox(id))), v.w, v.h, 72, 8));
  }

  /** Shows a layer (selecting it), moving the camera only when it is out of view. */
  reveal(id: string) {
    const page = pageOf(this.doc, id);
    if (page && page.id !== this.state.pageId) this.store.set({ pageId: page.id });
    requestAnimationFrame(() => {
      const b = this.worldBox(id);
      const v = this.viewport();
      const c = this.state.camera;
      const sx = b.x * c.zoom + c.x;
      const sy = b.y * c.zoom + c.y;
      if (sx < 0 || sy < 0 || sx + b.w * c.zoom > v.w || sy + b.h * c.zoom > v.h) this.setCamera(fitBox(b, v.w, v.h, 120, Math.max(c.zoom, 0.25)));
    });
  }

  // --- Assets --------------------------------------------------------------------------------------

  assetUrl = (asset: string): string => {
    const url = this.assetUrls.get(asset);
    if (url) return url;
    if (!this.assetLoading.has(asset) && asset) {
      this.assetLoading.add(asset);
      this.api
        .assetUrl(this.deptId, asset)
        .then((u) => {
          this.assetUrls.set(asset, u);
          this.store.set((s) => ({ assetsVersion: s.assetsVersion + 1 }));
        })
        .catch(() => this.assetLoading.delete(asset));
    }
    return BLANK;
  };

  // --- Text ----------------------------------------------------------------------------------------

  /** Starts writing a new text layer (Text tool): it exists only once it has words. */
  startNewText(parent: string, at: Point, width: number | null) {
    const id = randomId();
    const node: NodeInput = { id, type: "text", text: "", x: r2(at.x), y: r2(at.y) };
    if (width) {
      node.w = r2(width);
      node.sizing = { h: "fixed", v: "hug" };
    }
    this.textDraft = { op: { op: "create", parent, node }, id };
    this.redraw({ selection: [id], editingText: id, tool: "move" });
  }

  startTextEdit(id: string) {
    if (this.state.readOnly) return;
    const n = this.doc.nodes[id];
    if (n?.type !== "text" || n.locked) return;
    this.redraw({ selection: [id], editingText: id });
  }

  /** Ends writing: the layer's words, or null to cancel. An empty layer is removed. */
  endTextEdit(text: string | null) {
    const id = this.state.editingText;
    if (!id) return;
    const draft = this.textDraft && this.textDraft.id === id ? this.textDraft : null;
    this.textDraft = null;
    const clean = text === null ? null : text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    if (draft) {
      if (clean && clean.trim()) {
        const node = { ...draft.op.node, text: clean, name: clean.trim().split("\n")[0].slice(0, 40) };
        this.commit([{ ...draft.op, node }], { select: [id] });
      }
      this.redraw({ editingText: null });
      return;
    }
    const n = this.sync.view.nodes[id];
    this.redraw({ editingText: null });
    if (!n || n.type !== "text" || clean === null) return;
    if (!clean.trim()) this.commit([{ op: "delete", id }], { select: [] });
    else if (clean !== n.text) {
      // A layer named after its words follows them.
      const followName = n.name === n.text.trim().split("\n")[0].slice(0, 40) || n.name === "Text";
      this.commit([{ op: "update", id, set: followName ? { text: clean, name: clean.trim().split("\n")[0].slice(0, 40) } : { text: clean } }], { select: [id] });
    }
  }

  /** Finishes any text being written (reading it from the page). */
  endTextIfAny() {
    const id = this.state.editingText;
    if (!id) return;
    const el = this.elements.get(id);
    this.endTextEdit(el ? el.innerText : null);
  }

  // --- Commands ------------------------------------------------------------------------------------

  private selRoots(): string[] {
    return roots(this.doc, this.state.selection);
  }

  updateSelection(set: Record<string, unknown>, key?: string, ids = this.state.selection) {
    const ops: Op[] = ids.filter((id) => this.doc.nodes[id]).map((id) => ({ op: "update", id, set }));
    this.commit(ops, { key: key ?? mergeKey(ids, Object.keys(set)) });
  }

  /** Per-layer updates (a function of each layer), as one step. */
  updateEach(fn: (n: DesignNode) => Record<string, unknown> | null, key?: string, ids = this.state.selection) {
    const ops: Op[] = [];
    const props = new Set<string>();
    for (const id of ids) {
      const n = this.doc.nodes[id];
      if (!n) continue;
      const set = fn(n);
      if (!set || !Object.keys(set).length) continue;
      Object.keys(set).forEach((k) => props.add(k));
      ops.push({ op: "update", id, set });
    }
    this.commit(ops, { key: key ?? mergeKey(ids, [...props]) });
  }

  deleteSelection() {
    const ids = this.selRoots();
    if (!ids.length) return;
    this.commit(
      ids.map((id) => ({ op: "delete", id })),
      { select: [] },
    );
  }

  /** Copies of the selection next to it (Cmd+D, Option-drag uses `duplicateOps`). */
  duplicate() {
    const { ops, ids } = this.duplicateOps(this.selRoots(), 10, 10);
    if (ops.length) this.commit(ops, { select: ids });
  }

  duplicateOps(ids: string[], dx: number, dy: number, keepIds?: Record<string, string>): { ops: Op[]; ids: string[]; map: Record<string, string> } {
    const doc = this.doc;
    const ops: Op[] = [];
    const out: string[] = [];
    const map: Record<string, string> = {};
    for (const id of ids) {
      const n = doc.nodes[id];
      if (!n) continue;
      const input = withFreshIds(nodeInput(doc, id));
      if (keepIds?.[id]) input.id = keepIds[id];
      map[id] = input.id as string;
      const flow = inFlow(n, doc.nodes[n.parent]);
      if (!flow) {
        input.x = r2(n.x + dx);
        input.y = r2(n.y + dy);
      }
      const list = childrenOf(doc, n.parent) ?? [];
      ops.push({ op: "create", parent: n.parent, index: list.indexOf(id) + 1, node: input });
      out.push(input.id as string);
    }
    return { ops, ids: out, map };
  }

  group() {
    const ids = this.selRoots();
    if (!ids.length) return;
    const parent = this.doc.nodes[ids[0]].parent;
    if (ids.some((id) => this.doc.nodes[id].parent !== parent)) return this.notice("Group layers that share a parent.");
    const list = childrenOf(this.doc, parent) ?? [];
    const ordered = [...ids].sort((a, b) => list.indexOf(a) - list.indexOf(b));
    const ops: Op[] = [{ op: "create", parent, index: list.indexOf(ordered[ordered.length - 1]) + 1, node: { id: "$g", type: "group", name: "Group" } }];
    for (const id of ordered) {
      ops.push({ op: "move", id, parent: "$g" });
      ops.push(...this.pinPlace(id));
    }
    this.commit(ops, { select: ["$g"] });
  }

  /** Writes a layer's measured place into x and y (before it leaves auto layout). */
  private pinPlace(id: string): Op[] {
    const n = this.doc.nodes[id];
    if (!n || !inFlow(n, this.doc.nodes[n.parent])) return [];
    const b = this.boxOf(id);
    return [{ op: "update", id, set: { x: b.x, y: b.y, w: b.w, h: n.type === "line" ? 0 : b.h, absolute: false } }];
  }

  /** Puts the selection in a new frame that fits it (Option+Cmd+G); `layout` adds auto layout. */
  frameSelection(layout?: "row" | "column") {
    const ids = this.selRoots();
    if (!ids.length) return;
    const parent = this.doc.nodes[ids[0]].parent;
    if (ids.some((id) => this.doc.nodes[id].parent !== parent)) return this.notice("Frame layers that share a parent.");
    const boxes = ids.map((id) => ({ id, b: boundsInParent({ ...this.boxOf(id), rotation: this.doc.nodes[id].rotation }) }));
    const all = union(boxes.map((x) => x.b));
    const list = childrenOf(this.doc, parent) ?? [];
    const flowParent = this.doc.nodes[parent]?.type === "frame" && (this.doc.nodes[parent] as FrameNode).layout.mode !== "none";
    let ordered = [...ids].sort((a, b) => list.indexOf(a) - list.indexOf(b));
    let gap = 0;
    if (layout) {
      const key = layout === "row" ? "x" : "y";
      boxes.sort((a, b) => a.b[key] - b.b[key]);
      ordered = boxes.map((x) => x.id);
      const gaps: number[] = [];
      for (let i = 1; i < boxes.length; i++) gaps.push(layout === "row" ? boxes[i].b.x - (boxes[i - 1].b.x + boxes[i - 1].b.w) : boxes[i].b.y - (boxes[i - 1].b.y + boxes[i - 1].b.h));
      gap = gaps.length ? Math.max(0, Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length)) : 8;
    }
    const node: NodeInput = {
      id: "$f",
      type: "frame",
      name: layout ? "Auto layout" : "Frame",
      x: r2(all.x),
      y: r2(all.y),
      w: r2(all.w),
      h: r2(all.h),
      fills: [],
      clip: false,
    };
    if (layout) {
      node.layout = { mode: layout, gap, padding: [0, 0, 0, 0], align: "start", justify: "start", wrap: false };
      node.sizing = { h: "hug", v: "hug" };
    }
    const ops: Op[] = [{ op: "create", parent, index: list.indexOf(ordered[0]), node }];
    for (const id of ordered) {
      const b = this.boxOf(id);
      const n = this.doc.nodes[id];
      ops.push({ op: "move", id, parent: "$f" });
      const set: Record<string, unknown> = { x: r2(b.x - all.x), y: r2(b.y - all.y) };
      if (flowParent) Object.assign(set, { w: b.w, h: n.type === "line" ? 0 : b.h });
      ops.push({ op: "update", id, set });
    }
    this.commit(ops, { select: ["$f"] });
  }

  /** Shift+A: auto layout on a frame, or a new auto-layout frame around the selection. */
  autoLayout() {
    const ids = this.selRoots();
    if (!ids.length) return;
    if (ids.length === 1 && this.doc.nodes[ids[0]].type === "frame") {
      const f = this.doc.nodes[ids[0]] as FrameNode;
      if (f.layout.mode !== "none") return this.updateSelection({ layout: { mode: "none" } });
      // Children in reading order go into the flow, in the direction they mostly run.
      const kids = f.children.filter((c) => this.doc.nodes[c]);
      const boxes = kids.map((c) => this.boxOf(c));
      const spreadX = boxes.length ? Math.max(...boxes.map((b) => b.x)) - Math.min(...boxes.map((b) => b.x)) : 0;
      const spreadY = boxes.length ? Math.max(...boxes.map((b) => b.y)) - Math.min(...boxes.map((b) => b.y)) : 1;
      const mode = spreadX > spreadY ? "row" : "column";
      const order = kids.map((c, i) => ({ c, v: mode === "row" ? boxes[i].x : boxes[i].y })).sort((a, b) => a.v - b.v);
      const ops: Op[] = [{ op: "update", id: f.id, set: { layout: { mode, gap: 8, padding: [16, 16, 16, 16] } } }];
      if (kids.length) ops.push({ op: "reorder", parent: f.id, children: order.map((o) => o.c) });
      this.commit(ops);
      return;
    }
    const boxes = ids.map((id) => this.boxOf(id));
    const spreadX = Math.max(...boxes.map((b) => b.x)) - Math.min(...boxes.map((b) => b.x));
    const spreadY = Math.max(...boxes.map((b) => b.y)) - Math.min(...boxes.map((b) => b.y));
    this.frameSelection(spreadX > spreadY ? "row" : "column");
  }

  ungroup() {
    const ids = this.selRoots().filter((id) => isContainer(this.doc, id));
    if (!ids.length) return;
    const doc = this.doc;
    const ops: Op[] = [];
    const freed: string[] = [];
    for (const id of ids) {
      const g = doc.nodes[id] as ParentNode;
      const list = childrenOf(doc, g.parent) ?? [];
      let index = list.indexOf(id);
      const parentFlow = doc.nodes[g.parent]?.type === "frame" && (doc.nodes[g.parent] as FrameNode).layout.mode !== "none";
      for (const c of g.children) {
        const n = doc.nodes[c];
        const b = this.boxOf(c);
        const centreWorld = this.worldCentre(c);
        const parentM = doc.nodes[g.parent] ? this.worldMatrix(g.parent) : ([1, 0, 0, 1, 0, 0] as Mat);
        const local = apply(invert(parentM), centreWorld);
        ops.push({ op: "move", id: c, parent: g.parent, index: index++ });
        const set: Record<string, unknown> = { x: r2(local.x - b.w / 2), y: r2(local.y - b.h / 2) };
        if (g.type === "frame" && g.rotation) set.rotation = n.rotation + g.rotation;
        if (inFlow(n, g)) Object.assign(set, { w: b.w, h: n.type === "line" ? 0 : b.h });
        if (parentFlow) set.absolute = false;
        ops.push({ op: "update", id: c, set });
        freed.push(c);
      }
      if (g.type === "frame") ops.push({ op: "delete", id });
    }
    this.commit(ops, { select: freed });
  }

  /** Forward or back one step, or to the front or back, within each layer's parent. */
  arrange(where: "forward" | "backward" | "front" | "back") {
    const ids = this.selRoots();
    if (!ids.length) return;
    const byParent = new Map<string, string[]>();
    for (const id of ids) {
      const p = this.doc.nodes[id].parent;
      byParent.set(p, [...(byParent.get(p) ?? []), id]);
    }
    const ops: Op[] = [];
    for (const [parent, moving] of byParent) {
      const list = [...(childrenOf(this.doc, parent) ?? [])];
      const set = new Set(moving);
      let next: string[];
      if (where === "front") next = [...list.filter((c) => !set.has(c)), ...list.filter((c) => set.has(c))];
      else if (where === "back") next = [...list.filter((c) => set.has(c)), ...list.filter((c) => !set.has(c))];
      else {
        next = [...list];
        const order = where === "forward" ? [...next.keys()].reverse() : [...next.keys()];
        for (const i of order) {
          const j = where === "forward" ? i + 1 : i - 1;
          if (set.has(next[i]) && j >= 0 && j < next.length && !set.has(next[j])) [next[i], next[j]] = [next[j], next[i]];
        }
      }
      if (!sameList(next, list)) ops.push({ op: "reorder", parent, children: next });
    }
    this.commit(ops);
  }

  nudge(dx: number, dy: number) {
    const ids = this.selRoots().filter((id) => !this.doc.nodes[id].locked);
    const doc = this.doc;
    const ops: Op[] = [];
    for (const id of ids) {
      const n = doc.nodes[id];
      if (inFlow(n, doc.nodes[n.parent])) continue;
      const d = deltaIn(this.parentMatrix(id), dx, dy);
      ops.push({ op: "update", id, set: { x: r2(n.x + d.x), y: r2(n.y + d.y) } });
    }
    if (ops.length) this.commit(ops, { key: mergeKey(ids, ["nudge"]) });
  }

  flip(axis: "h" | "v") {
    const ids = this.selRoots();
    if (ids.length) this.commit(flipOps(this.doc, ids, axis, this.boxOf));
  }

  /**
   * The Scale tool's numbers: the selection scaled by `k` (type, strokes, radii, effects and
   * spacing with it), keeping the point `anchor` (0 to 1 across and down its box) where it is.
   * Several layers scale as one box about that point.
   */
  scaleSelection(k: number, anchor: Point) {
    if (!(k > 0) || Math.abs(k - 1) < 1e-6) return;
    if (this.state.readOnly) return this.notice("This version is read only.");
    const doc = this.doc;
    const ids = this.selRoots().filter((id) => !doc.nodes[id].locked);
    if (!ids.length) return;
    const many = ids.length > 1;
    const all = many ? union(ids.map((id) => this.worldBox(id))) : null;
    const pivot = all ? { x: all.x + anchor.x * all.w, y: all.y + anchor.y * all.h } : null;
    const ops: Op[] = [];
    for (const id of ids) {
      const n = doc.nodes[id];
      const b = this.boxOf(id);
      const w = b.w * k;
      const h = n.type === "line" ? 0 : b.h * k;
      const set: Record<string, unknown> = { ...scaledProps({ ...n, w: b.w, h: b.h } as DesignNode, k), ...fillToFixed(n) };
      if (!inFlow(n, doc.nodes[n.parent])) {
        let c: Point;
        if (pivot) {
          const wc = this.worldCentre(id);
          c = apply(invert(this.parentMatrix(id)), { x: pivot.x + (wc.x - pivot.x) * k, y: pivot.y + (wc.y - pivot.y) * k });
        } else {
          // The anchor stays put on screen, the box turned with the layer.
          const a = localToParent(b, n.rotation, { x: anchor.x * b.w, y: anchor.y * b.h });
          const off = apply(rotate(n.rotation), { x: anchor.x * w - w / 2, y: anchor.y * h - h / 2 });
          c = { x: a.x - off.x, y: a.y - off.y };
        }
        set.x = r2(c.x - w / 2);
        set.y = r2(c.y - h / 2);
      }
      ops.push({ op: "update", id, set }, ...scaleInsideOps(doc, id, k));
    }
    this.commit(ops);
  }

  selectAll() {
    const sel = this.state.selection;
    const parent = sel.length ? this.doc.nodes[sel[0]]?.parent : this.state.pageId;
    const list = (parent ? childrenOf(this.doc, parent) : undefined) ?? [];
    this.select(list.filter((id) => pickable(this.doc, id)));
  }

  /** Esc: out of a tool, then up one level, then nothing selected. */
  escape() {
    const s = this.state;
    if (s.draftPin || s.openComment) return this.store.set({ draftPin: null, openComment: null });
    if (s.tool !== "move" && s.tool !== "scale") return this.setTool("move");
    // Scale keeps its selection steps, then hands back to Move once nothing is selected.
    if (!s.selection.length) return s.tool === "scale" ? this.setTool("move") : undefined;
    const parent = this.doc.nodes[s.selection[0]]?.parent;
    if (parent && this.doc.nodes[parent]) this.select([parent]);
    else this.select([]);
  }

  /** Enter: into a container, or write in a text layer. */
  enter() {
    const sel = this.state.selection;
    if (sel.length !== 1) return;
    const n = this.doc.nodes[sel[0]];
    if (n?.type === "text") this.startTextEdit(n.id);
    else if (n && (n.type === "frame" || n.type === "group") && n.children.length) this.select(n.children.filter((c) => pickable(this.doc, c)));
  }

  toggle(prop: "visible" | "locked", ids = this.state.selection) {
    if (!ids.length) return;
    const first = this.doc.nodes[ids[0]];
    if (!first) return;
    const value = !first[prop];
    this.commit(
      ids.map((id) => ({ op: "update", id, set: { [prop]: value } })),
      { select: prop === "visible" || !value ? this.state.selection : this.state.selection.filter((id) => !ids.includes(id)) },
    );
  }

  /** Lines layers up with each other (two or more) or with their parent (one). */
  align(edge: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") {
    const ids = this.selRoots().filter((id) => !inFlow(this.doc.nodes[id], this.doc.nodes[this.doc.nodes[id].parent]));
    if (!ids.length) return;
    let target: Box;
    if (ids.length > 1) target = union(ids.map((id) => this.worldBox(id)));
    else {
      const p = this.doc.nodes[ids[0]].parent;
      if (!this.doc.nodes[p]) return;
      target = this.worldBox(p);
    }
    const ops: Op[] = [];
    for (const id of ids) {
      const b = this.worldBox(id);
      let dx = 0;
      let dy = 0;
      if (edge === "left") dx = target.x - b.x;
      if (edge === "right") dx = target.x + target.w - (b.x + b.w);
      if (edge === "hcenter") dx = target.x + target.w / 2 - (b.x + b.w / 2);
      if (edge === "top") dy = target.y - b.y;
      if (edge === "bottom") dy = target.y + target.h - (b.y + b.h);
      if (edge === "vcenter") dy = target.y + target.h / 2 - (b.y + b.h / 2);
      if (!dx && !dy) continue;
      const n = this.doc.nodes[id];
      const d = deltaIn(this.parentMatrix(id), dx, dy);
      ops.push({ op: "update", id, set: { x: r2(n.x + d.x), y: r2(n.y + d.y) } });
    }
    this.commit(ops);
  }

  /** Even gaps between three or more layers. */
  distribute(axis: "h" | "v") {
    const ids = this.selRoots().filter((id) => !inFlow(this.doc.nodes[id], this.doc.nodes[this.doc.nodes[id].parent]));
    if (ids.length < 3) return this.notice("Select three or more layers to space them evenly.");
    const items = ids.map((id) => ({ id, b: this.worldBox(id) })).sort((a, b) => (axis === "h" ? a.b.x - b.b.x : a.b.y - b.b.y));
    const first = items[0].b;
    const last = items[items.length - 1].b;
    const total = axis === "h" ? last.x + last.w - first.x : last.y + last.h - first.y;
    const sizes = items.reduce((s, it) => s + (axis === "h" ? it.b.w : it.b.h), 0);
    const gap = (total - sizes) / (items.length - 1);
    let at = axis === "h" ? first.x : first.y;
    const ops: Op[] = [];
    for (const it of items) {
      const delta = at - (axis === "h" ? it.b.x : it.b.y);
      at += (axis === "h" ? it.b.w : it.b.h) + gap;
      if (Math.abs(delta) < 0.005) continue;
      const n = this.doc.nodes[it.id];
      const d = deltaIn(this.parentMatrix(it.id), axis === "h" ? delta : 0, axis === "v" ? delta : 0);
      ops.push({ op: "update", id: it.id, set: { x: r2(n.x + d.x), y: r2(n.y + d.y) } });
    }
    this.commit(ops);
  }

  // --- Clipboard -----------------------------------------------------------------------------------

  copyText(): string | null {
    const ids = this.selRoots();
    if (!ids.length) return null;
    this.clip = copyPayload(this.doc, ids);
    return serialize(this.clip);
  }

  cut(): string | null {
    const text = this.copyText();
    if (text) this.deleteSelection();
    return text;
  }

  /** Pastes from a clipboard: our layers, pictures, SVG markup, or plain text. */
  async paste(data: DataTransfer | null) {
    if (this.state.readOnly) return this.notice("This version is read only.");
    const files = data ? [...data.files] : [];
    if (files.length) return this.importFiles(files);
    const text = data?.getData("text/plain") ?? "";
    const payload = parsePayload(text) ?? (!text && this.clip ? this.clip : null);
    if (payload) return this.pastePayload(payload);
    const html = data?.getData("text/html") ?? "";
    const svg = /<svg[\s\S]*<\/svg>/i.exec(text)?.[0] ?? /<svg[\s\S]*<\/svg>/i.exec(html)?.[0];
    if (svg) {
      const id = await this.importSvg(svg, "Pasted SVG");
      if (id) this.select([id]);
      return;
    }
    // A web page's picture: HTML with one <img>.
    const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
    const src = imgs.length === 1 ? /\bsrc\s*=\s*["']([^"']+)["']/i.exec(imgs[0])?.[1] : undefined;
    if (src) {
      try {
        const blob = src.startsWith("data:") ? dataUrlBlob(src) : await fetch(src).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))));
        if (!/^image\//.test(blob.type)) throw new Error("not a picture");
        const parent = this.targetFrame() ?? this.state.pageId;
        const id = await this.importImage(blob, "Pasted picture", this.viewCentre(), parent, undefined, `picture.${blob.type.split("/")[1].replace("jpeg", "jpg").replace("svg+xml", "svg")}`);
        if (id) this.select([id]);
      } catch {
        this.notice("That picture could not be read from the page it came from. Copy the picture itself, or save it and drop it here.");
      }
      return;
    }
    if (text.trim()) {
      const at = this.viewCentre();
      const parent = this.targetFrame() ?? this.state.pageId;
      const node = textNode(text);
      const p = this.toParent(parent, at);
      this.commit([{ op: "create", parent, node: { ...node, id: "$t", x: r2(p.x), y: r2(p.y) } }], { select: ["$t"] });
    }
  }

  private pastePayload(payload: ClipPayload) {
    const doc = this.doc;
    const target = this.targetFrame(payload);
    let parent = target ?? this.state.pageId;
    let dx = 0;
    let dy = 0;
    const from = payload.items[0].from;
    const sameParent = !target && payload.items.every((i) => i.from === from) && (doc.nodes[from] ? pageOf(doc, from)?.id === this.state.pageId : from === this.state.pageId);
    if (sameParent) {
      parent = from;
      dx = 10;
      dy = 10;
    } else {
      const box = payloadBox(payload);
      const centreAt = target ? this.toParent(target, this.worldCentre(target)) : this.viewCentre();
      dx = r2(centreAt.x - (box.x + box.w / 2));
      dy = r2(centreAt.y - (box.y + box.h / 2));
    }
    const { ops, ids } = pasteOps(payload, { parent, dx, dy });
    this.commit(ops, { select: ids });
  }

  /** Pastes the editor's last copy centred on a page point, into the frame there. */
  pasteHere(at: Point, parent: string) {
    if (this.state.readOnly) return this.notice("This version is read only.");
    const payload = this.clip;
    if (!payload) return this.notice("Copy some layers first.");
    const box = payloadBox(payload);
    const c = this.toParent(parent, at);
    const { ops, ids } = pasteOps(payload, { parent, dx: r2(c.x - (box.x + box.w / 2)), dy: r2(c.y - (box.y + box.h / 2)) });
    this.commit(ops, { select: ids });
  }

  /** The `design:<item>/<frame>` reference of the selection's screen (or the file). */
  reference(): string {
    const id = this.state.selection[0];
    let top: string | undefined = id;
    while (top && this.doc.nodes[top] && this.doc.nodes[this.doc.nodes[top].parent]) top = this.doc.nodes[top].parent;
    return top && this.doc.nodes[top]?.type === "frame" ? `design:${this.itemId}/${top}` : `design:${this.itemId}`;
  }

  async copyReference() {
    const ref = this.reference();
    try {
      await navigator.clipboard.writeText(ref);
      this.notice(`Copied ${ref}. Paste it into any agent's chat.`);
    } catch {
      this.notice(`The reference is ${ref}.`);
    }
  }

  /** Starts a comment pinned at a page point (on the deepest layer there). */
  commentAt(at: Point) {
    const nodeId = this.deepestAt(at);
    const local = nodeId ? apply(invert(this.worldMatrix(nodeId)), at) : at;
    this.store.set({ tool: "comment", draftPin: { pageId: this.state.pageId, nodeId, x: r2(local.x), y: r2(local.y) }, openComment: null });
  }

  /** The frame new layers go into: the one selected frame (not part of what is pasted). */
  private targetFrame(payload?: ClipPayload): string | null {
    const sel = this.state.selection;
    if (sel.length !== 1) return null;
    const n = this.doc.nodes[sel[0]];
    if (n?.type !== "frame") return null;
    // Copying a screen and pasting with it selected makes a second screen beside it, not one inside.
    if (payload && payload.items.length === 1 && payload.items[0].node.type === "frame" && !this.doc.nodes[n.parent]) return null;
    return n.id;
  }

  viewCentre(): Point {
    const v = this.viewport();
    return toWorld(this.state.camera, { x: v.w / 2, y: v.h / 2 });
  }

  // --- Import and export ---------------------------------------------------------------------------

  /** Adds files: pictures and SVG become layers (centred on `at`), design files become pages. */
  async importFiles(files: File[], at?: Point, parentHint?: string) {
    if (this.state.readOnly) return this.notice("This version is read only.");
    let point = at ?? this.viewCentre();
    const parent = parentHint ?? this.targetFrame() ?? this.state.pageId;
    const made: string[] = [];
    for (const file of files) {
      const kind = fileKind(file.name, file.type);
      try {
        if (kind === "json") {
          const read = readDesignJson(await file.text());
          if ("error" in read) {
            this.notice(read.error);
            continue;
          }
          const ids = this.commit(importDocOps(read.doc));
          const first = ids?.["$page0"];
          if (first) this.setPage(first);
          this.notice(`Added ${read.doc.pages.length === 1 ? "a page" : `${read.doc.pages.length} pages`} from ${file.name}.`);
          continue;
        }
        if (kind === "svg") {
          const text = await file.text();
          const id = await this.importSvg(text, file.name.replace(/\.svg$/i, ""), point, parent, file);
          if (id) made.push(id);
        } else if (kind === "image") {
          const id = await this.importImage(file, file.name.replace(/\.[^.]+$/, ""), point, parent);
          if (id) made.push(id);
        } else {
          this.notice(`${file.name} is not a picture, an SVG or a design file.`);
          continue;
        }
        point = { x: point.x + 24, y: point.y + 24 };
      } catch (e) {
        this.notice(e instanceof Error ? sentence(e.message) : `${file.name} could not be added.`);
      }
    }
    if (made.length) this.select(made);
  }

  private async importSvg(text: string, name: string, at = this.viewCentre(), parent = this.targetFrame() ?? this.state.pageId, file?: Blob): Promise<string | null> {
    const vector = svgToVector(text, name || "Vector");
    if (vector) {
      const p = this.placeAt(parent, at, vector.w as number, vector.h as number);
      const ids = this.commit([{ op: "create", parent, node: { ...vector, id: "$v", x: p.x, y: p.y } }], { select: ["$v"] });
      return ids?.$v ?? null;
    }
    const read = svgToLayers(text, name || "SVG");
    if ("fail" in read) {
      const size = svgSize(text) ?? { w: 200, h: 200 };
      const id = await this.importImage(file ?? new Blob([text], { type: "image/svg+xml" }), name || "Picture", at, parent, size, "image.svg");
      this.notice(`Added as a picture: ${read.fail}.`);
      return id;
    }
    const assets: Record<string, string> = {};
    let lost = 0;
    for (const img of read.images) {
      try {
        const blob = dataUrlBlob(img.href);
        const info = await this.api.upload(this.itemId, blob, `picture.${blob.type.split("/")[1] === "jpeg" ? "jpg" : (blob.type.split("/")[1] ?? "png").replace("svg+xml", "svg")}`);
        assets[img.key] = info.asset;
      } catch {
        lost++;
      }
    }
    const node = withAssets(read.node, assets);
    if (!node) return null;
    const w = (node.w as number | undefined) ?? 100;
    const h = (node.h as number | undefined) ?? 100;
    const p = this.placeAt(parent, at, w, h);
    const ids = this.commit([{ op: "create", parent, node: { ...node, id: "$s", x: p.x, y: p.y } }], { select: ["$s"] });
    const notes = [...read.warnings, ...(lost ? [`${lost === 1 ? "A picture" : `${lost} pictures`} could not be added.`] : [])];
    if (ids && notes.length) this.notice(`Added as layers. ${notes[0]}${notes.length > 1 ? ` (and ${notes.length - 1} more)` : ""}`);
    return ids?.$s ?? null;
  }

  private async importImage(blob: Blob, name: string, at: Point, parent: string, natural?: { w: number; h: number }, fileName?: string): Promise<string | null> {
    this.notice(`Adding ${name || "the picture"}…`);
    const info = await this.api.upload(this.itemId, blob, fileName ?? ((blob as File).name || `${name}.png`));
    const size = fitSize(natural?.w ?? info.width, natural?.h ?? info.height);
    const p = this.placeAt(parent, at, size.w, size.h);
    const ids = this.commit([{ op: "create", parent, node: { id: "$i", type: "image", name: name || "Picture", asset: info.asset, x: p.x, y: p.y, w: size.w, h: size.h } }], { select: ["$i"] });
    this.store.set({ notice: null });
    return ids?.$i ?? null;
  }

  /** What an SVG export takes: the selection, or the page's first frame. */
  private svgTargets(): string[] {
    const sel = this.state.selection.filter((id) => this.doc.nodes[id]);
    if (sel.length) return sel;
    const first = this.doc.pages.find((p) => p.id === this.state.pageId)?.children.find((id) => this.doc.nodes[id]?.type === "frame");
    return first ? [first] : [];
  }

  private svgName(ids: string[]): string {
    return ids.length === 1 ? this.doc.nodes[ids[0]].name : this.doc.name;
  }

  /**
   * Copies the selection (or first frame) as SVG text, so Cmd+V in Figma makes editable layers.
   * The clipboard write starts inside the click; the SVG (pictures embedded) follows.
   */
  async copySvg() {
    this.endTextIfAny();
    const ids = this.svgTargets();
    if (!ids.length) return this.notice("Select a frame or layers to copy.");
    const text = exportSvg(this, ids);
    text.catch(() => undefined);
    const done = () => this.notice("Copied as SVG. In Figma, press Cmd+V to paste it as layers.");
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })]);
        return done();
      }
    } catch {
      /* try the next way */
    }
    let svg: string;
    try {
      svg = await text;
    } catch (e) {
      return this.notice(e instanceof Error ? sentence(e.message) : "The SVG could not be made.");
    }
    try {
      await navigator.clipboard.writeText(svg);
      return done();
    } catch {
      /* try the next way */
    }
    const field = document.createElement("textarea");
    field.value = svg;
    field.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(field);
    field.select();
    const ok = document.execCommand("copy");
    field.remove();
    if (ok) done();
    else this.notice("The clipboard did not take it. Use Download SVG instead.");
  }

  async downloadSvg() {
    this.endTextIfAny();
    const ids = this.svgTargets();
    if (!ids.length) return this.notice("Select a frame or layers to export.");
    try {
      const svg = await exportSvg(this, ids);
      download(new Blob([svg], { type: "image/svg+xml" }), exportName(this.svgName(ids), "svg"));
    } catch (e) {
      this.notice(e instanceof Error ? sentence(e.message) : "The SVG could not be made.");
    }
  }

  /** Imports from a Figma link; shows the new layers once they have arrived. Answers the notes. */
  async importFigma(request: { url: string; token?: string; remember?: boolean }): Promise<string[]> {
    const answer = await this.api.importFigma(this.itemId, { ...request, pageId: this.state.pageId });
    for (let i = 0; i < 30 && !answer.nodeIds.every((id) => this.sync.view.nodes[id]); i++) await new Promise((r) => setTimeout(r, 100));
    if (!answer.nodeIds.every((id) => this.sync.view.nodes[id])) await this.reload(true);
    const ids = answer.nodeIds.filter((id) => this.sync.view.nodes[id]);
    if (answer.pageId && this.doc.pages.some((p) => p.id === answer.pageId)) this.store.set({ pageId: answer.pageId });
    this.select(ids);
    requestAnimationFrame(() => (ids.length ? this.fitSelection() : this.fitAll()));
    return answer.warnings;
  }

  /** Exports the selection (or the page's first frame), or the whole file as JSON. */
  async exportAs(format: ExportFormat, scale: 1 | 2 | 3 = 1) {
    let nodeId: string | undefined;
    let name = this.doc.name;
    if (format !== "json") {
      nodeId = this.state.selection[0] ?? this.doc.pages.find((p) => p.id === this.state.pageId)?.children.find((id) => this.doc.nodes[id]?.type === "frame");
      if (!nodeId) return this.notice("Select a frame or a layer to export.");
      name = this.doc.nodes[nodeId].name;
    }
    try {
      const blob = await this.api.exportFile(this.itemId, { nodeId, format, scale: format === "png" ? scale : undefined });
      download(blob, exportName(name, format, format === "png" ? scale : undefined));
    } catch (e) {
      this.notice(e instanceof Error ? sentence(e.message) : "The export did not work.");
    }
  }

  // --- References ----------------------------------------------------------------------------------

  async addImageReference(file: File) {
    try {
      const info = await this.api.upload(this.itemId, file, file.name);
      this.commit([{ op: "ref.add", ref: { kind: "image", title: file.name.replace(/\.[^.]+$/, ""), note: "", asset: info.asset } }]);
    } catch (e) {
      this.notice(e instanceof Error ? sentence(e.message) : "That picture could not be added.");
    }
  }

  addReference(ref: Partial<Reference> & { kind: Reference["kind"] }) {
    this.commit([{ op: "ref.add", ref }]);
  }

  /** A reference dropped on the canvas: a picture becomes an image layer, a link or design a text note. */
  dropReference(refId: string, at: Point, parent: string) {
    const ref = this.doc.references.find((r) => r.id === refId);
    if (!ref || this.state.readOnly) return;
    if (ref.kind === "image" && ref.asset) {
      const img = new Image();
      img.onload = () => {
        const size = fitSize(img.naturalWidth, img.naturalHeight, 480);
        const p = this.placeAt(parent, at, size.w, size.h);
        this.commit([{ op: "create", parent, node: { id: "$i", type: "image", name: ref.title || "Reference", asset: ref.asset, x: p.x, y: p.y, w: size.w, h: size.h } }], { select: ["$i"] });
      };
      img.onerror = () => {
        const p = this.placeAt(parent, at, 240, 240);
        this.commit([{ op: "create", parent, node: { id: "$i", type: "image", name: ref.title || "Reference", asset: ref.asset, x: p.x, y: p.y, w: 240, h: 240 } }], { select: ["$i"] });
      };
      img.src = this.assetUrl(ref.asset);
      return;
    }
    const words = ref.kind === "link" ? `${ref.title || ref.url}\n${ref.url ?? ""}` : `${ref.title || "Design"}\ndesign:${ref.itemId}`;
    const p = this.toParent(parent, at);
    this.commit([{ op: "create", parent, node: { id: "$t", type: "text", text: words.trim(), name: ref.title || "Reference", x: r2(p.x), y: r2(p.y), size: 14, fills: [{ type: "solid", color: "#3f3f46", opacity: 1, visible: true }] } }], { select: ["$t"] });
  }

  // --- Frames ----------------------------------------------------------------------------------------

  /** Sets a frame to a device size (keeping its top-left). */
  setDevice(deviceId: string) {
    const d = DEVICES.find((x) => x.id === deviceId);
    if (!d) return;
    this.updateEach((n) => (n.type === "frame" ? { w: d.w, h: d.h, sizing: { h: "fixed", v: "fixed" } } : null));
  }

  // --- Comments ----------------------------------------------------------------------------------------

  upsertComment(c: DesignComment) {
    this.store.set((s) => {
      const at = s.comments.findIndex((x) => x.id === c.id);
      const comments = at < 0 ? [...s.comments, c] : s.comments.map((x) => (x.id === c.id ? c : x));
      return { comments };
    });
  }

  async addComment(pin: DraftPin, text: string) {
    try {
      const c = await this.api.addComment(this.itemId, { ...pin, text });
      this.upsertComment(c);
      this.store.set({ draftPin: null, openComment: c.id, tool: "move" });
    } catch (e) {
      this.notice(e instanceof Error ? sentence(e.message) : "The comment was not saved.");
    }
  }

  async replyComment(id: string, text: string) {
    try {
      this.upsertComment(await this.api.reply(id, text));
    } catch (e) {
      this.notice(e instanceof Error ? sentence(e.message) : "The reply was not saved.");
    }
  }

  async setCommentState(id: string, state: DesignComment["state"]) {
    try {
      this.upsertComment(await this.api.setCommentState(id, state));
      if (state === "resolved") this.store.set({ openComment: null });
    } catch (e) {
      this.notice(e instanceof Error ? sentence(e.message) : "The comment did not change.");
    }
  }

  async removeComment(id: string) {
    try {
      await this.api.removeComment(id);
      this.store.set((s) => ({ comments: s.comments.filter((c) => c.id !== id), openComment: null }));
    } catch (e) {
      this.notice(e instanceof Error ? sentence(e.message) : "The comment was not removed.");
    }
  }

  /** Where a comment's pin is on the page (null when its layer is gone or on another page). */
  commentPoint(c: DesignComment): Point | null {
    if (c.pageId !== this.state.pageId) return null;
    if (!c.nodeId) return { x: c.x, y: c.y };
    if (!this.doc.nodes[c.nodeId]) return null;
    return apply(this.worldMatrix(c.nodeId), { x: c.x, y: c.y });
  }
}

// --- Helpers ---------------------------------------------------------------------------------------

export const r2 = (v: number) => {
  const out = Math.round(v * 100) / 100;
  return out === 0 ? 0 : out;
};

function sameList(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** A world move as a move in a parent's space. */
export function deltaIn(m: Mat, dx: number, dy: number): Point {
  const inv = invert(m);
  return { x: inv[0] * dx + inv[2] * dy, y: inv[1] * dx + inv[3] * dy };
}

/** First letter up, full stop at the end. */
export function sentence(s: string): string {
  const t = s.trim();
  if (!t) return t;
  return t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? "" : ".");
}

/** Every layer id a batch creates (nested children too). */
export function createdIds(ops: readonly Op[]): string[] {
  const out: string[] = [];
  const walk = (n: NodeInput) => {
    if (typeof n.id === "string") out.push(n.id);
    n.children?.forEach(walk);
  };
  for (const op of ops) if (op.op === "create") walk(op.node);
  return out;
}

/** The layer ids a batch touches. */
export function touched(ops: readonly Op[]): string[] {
  const out = new Set<string>();
  const nodeIds = (n: NodeInput) => {
    if (typeof n.id === "string") out.add(n.id);
  };
  for (const op of ops) {
    if (op.op === "update" || op.op === "move") out.add(op.id);
    else if (op.op === "create") nodeIds(op.node);
  }
  return [...out];
}

function withFreshIds(n: NodeInput): NodeInput {
  const out: NodeInput = { ...n, id: randomId() };
  if (n.children) out.children = n.children.map(withFreshIds);
  return out;
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** A data URL as a Blob. */
export function dataUrlBlob(url: string): Blob {
  const m = /^data:([^;,]+)?((?:;[^;,]+)*?)(;base64)?,(.*)$/s.exec(url);
  if (!m) throw new Error("not a data URL");
  const type = m[1] ?? "application/octet-stream";
  if (m[3]) {
    const bin = atob(m[4]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  }
  return new Blob([decodeURIComponent(m[4])], { type });
}
