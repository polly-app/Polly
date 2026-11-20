// The editor's state, in one small external store, so the canvas (one element per layer), the
// overlay and the panels each re-render only for the slice they read.

import { createContext, useContext, useSyncExternalStore } from "react";
import { emptyDoc } from "../../shared/design/ops";
import type { Author, DesignDoc } from "../../shared/design/types";
import type { Camera } from "./camera";
import type { DesignComment } from "./designApi";
import type { Box, Point } from "./geom";
import type { Gap, Guide } from "./snap";
import type { Controller } from "./controller";

export type AgentCursor = { by: Author; target: Point; at: number };

export type Tool = "move" | "scale" | "hand" | "frame" | "rect" | "ellipse" | "line" | "text" | "comment";
/** Tools that select and move layers (Scale resizes by scaling everything inside). */
export const selects = (t: Tool) => t === "move" || t === "scale";

export type Presence = { by: Author; text: string; at: number };
export type Flash = { ids: string[]; color: string; until: number; key: number };
/** A comment being written: where its pin goes. */
export type DraftPin = { pageId: string; nodeId: string | null; x: number; y: number };

export type EditorState = {
  status: "loading" | "ready" | "failed";
  failure: string;
  /** What is drawn: the confirmed file, our pending batches, and the gesture under way. */
  doc: DesignDoc;
  pageId: string;
  selection: string[];
  hover: string | null;
  tool: Tool;
  /** The device the Frame tool makes on a click. */
  framePreset: string;
  camera: Camera;
  /** Camera is moving (pan or zoom): text is drawn from a cached layer until it settles. */
  moving: boolean;
  spaceHeld: boolean;
  editingText: string | null;
  renaming: string | null;
  guides: Guide[];
  gaps: Gap[];
  marquee: Box | null;
  /** The size label while drawing or resizing (page space anchor). */
  sizeLabel: { at: Point; text: string } | null;
  notice: { text: string; key: number } | null;
  readOnly: boolean;
  comments: DesignComment[];
  commentsOpen: boolean;
  openComment: string | null;
  draftPin: DraftPin | null;
  presence: Record<string, Presence>;
  flashes: Flash[];
  leftTab: "layers" | "references";
  /** Bumped when an asset's picture arrives. */
  assetsVersion: number;
  connected: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** The Send to designer dialog is open. */
  sending: boolean;
  exportOpen: boolean;
  /** The canvas's right-click menu, in canvas pixels. */
  contextMenu: { x: number; y: number; at?: Point; parent?: string } | null;
  figmaOpen: boolean;
  /** Option is held: hovering a layer measures from the selection to it. */
  altHeld: boolean;
  /** Each agent's cursor: where it is heading on the page, and its last event. */
  cursors: Record<string, AgentCursor>;
  /** Top-level frames agents touched, and when. */
  work: Record<string, { agentId: string; at: number }>;
  /** New layers appearing one after another: id to delay in ms. */
  reveal: Record<string, number> | null;
  leftOpen: boolean;
  rightOpen: boolean;
};

export function initialState(readOnly: boolean): EditorState {
  return {
    status: "loading",
    failure: "",
    doc: emptyDoc(),
    pageId: "page-1",
    selection: [],
    hover: null,
    tool: "move",
    framePreset: "iphone-16",
    camera: { x: 0, y: 0, zoom: 1 },
    moving: false,
    spaceHeld: false,
    editingText: null,
    renaming: null,
    guides: [],
    gaps: [],
    marquee: null,
    sizeLabel: null,
    notice: null,
    readOnly,
    comments: [],
    commentsOpen: false,
    openComment: null,
    draftPin: null,
    presence: {},
    flashes: [],
    leftTab: "layers",
    assetsVersion: 0,
    connected: false,
    canUndo: false,
    canRedo: false,
    sending: false,
    exportOpen: false,
    contextMenu: null,
    figmaOpen: false,
    altHeld: false,
    cursors: {},
    work: {},
    reveal: null,
    leftOpen: true,
    rightOpen: true,
  };
}

export class Store {
  state: EditorState;
  private listeners = new Set<() => void>();

  constructor(state: EditorState) {
    this.state = state;
  }

  get = () => this.state;

  set(patch: Partial<EditorState> | ((s: EditorState) => Partial<EditorState>)) {
    const p = typeof patch === "function" ? patch(this.state) : patch;
    let changed = false;
    for (const k of Object.keys(p) as (keyof EditorState)[]) {
      if (this.state[k] !== p[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...p };
    this.listeners.forEach((l) => l());
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
}

export const EditorContext = createContext<Controller | null>(null);

export function useCtl(): Controller {
  const c = useContext(EditorContext);
  if (!c) throw new Error("design editor context missing");
  return c;
}

/** A slice of the editor state; re-renders when it changes (by reference). */
export function useEditor<T>(select: (s: EditorState) => T): T {
  const ctl = useCtl();
  return useSyncExternalStore(ctl.store.subscribe, () => select(ctl.store.state));
}
