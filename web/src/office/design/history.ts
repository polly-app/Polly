// Undo and redo, per user and local. Each entry holds the inverse ops of one gesture (from
// `inverseOps(before, after)`); undoing sends them as a new batch, so everyone sees it, and the
// inverse of that becomes the redo entry. Edits to the same thing (the same merge key: layers and
// property) within 1.5 s merge into one entry. Ops whose layers are gone (an agent deleted them)
// are dropped; an entry left with nothing to do is skipped and counted, so the editor can say so.
// Pure.

import { applyOps, childrenOf, isWithin, OpError } from "../../shared/design/ops";
import type { DesignDoc, NodeInput, Op } from "../../shared/design/types";

export type Entry = { ops: Op[]; key: string | null; at: number };
export type Direction = "undo" | "redo";

export const MERGE_MS = 1500;
export const MAX_ENTRIES = 200;

const hasPage = (doc: DesignDoc, id: string) => doc.pages.some((p) => p.id === id);
const hasParent = (doc: DesignDoc, id: string) => hasPage(doc, id) || doc.nodes[id]?.type === "frame" || doc.nodes[id]?.type === "group";

function idsIn(node: NodeInput, out: string[] = []): string[] {
  if (typeof node.id === "string") out.push(node.id);
  for (const c of node.children ?? []) idsIn(c, out);
  return out;
}

/**
 * The ops of an entry that still make sense on `doc`: ops on missing layers, pages or references
 * are dropped, and a child order is fitted to the children the parent has now.
 */
export function stillValid(ops: readonly Op[], doc: DesignDoc): Op[] {
  const out: Op[] = [];
  // Track ids the entry itself creates, so later ops on them stay.
  const made = new Set<string>();
  const nodeOk = (id: string) => !!doc.nodes[id] || made.has(id);
  for (const op of ops) {
    switch (op.op) {
      case "update":
      case "delete":
        if (nodeOk(op.id)) out.push(op);
        break;
      case "move":
        if (nodeOk(op.id) && (hasParent(doc, op.parent) || made.has(op.parent)) && !(doc.nodes[op.parent] && isWithin(doc, op.parent, op.id))) out.push(op);
        break;
      case "reorder":
        // Fitted below, against the children the parent has at that point of the batch.
        if (made.has(op.parent) || childrenOf(doc, op.parent)) out.push(op);
        break;
      case "create": {
        const ids = idsIn(op.node);
        if (!(hasParent(doc, op.parent) || made.has(op.parent))) break;
        if (ids.some((id) => doc.nodes[id] || hasPage(doc, id))) break;
        ids.forEach((id) => made.add(id));
        out.push(op);
        break;
      }
      case "page.create":
        if (op.page.id && (hasPage(doc, op.page.id) || doc.nodes[op.page.id])) break;
        if (op.page.id) made.add(op.page.id);
        out.push(op);
        break;
      case "page.update":
      case "page.move":
        if (hasPage(doc, op.id) || made.has(op.id)) out.push(op);
        break;
      case "page.delete":
        if (hasPage(doc, op.id)) out.push(op);
        break;
      case "ref.add":
        if (!(op.ref.id && doc.references.some((r) => r.id === op.ref.id))) out.push(op);
        break;
      case "ref.update":
      case "ref.remove":
        if (doc.references.some((r) => r.id === op.id)) out.push(op);
        break;
      case "doc.update":
        out.push(op);
        break;
    }
  }
  if (!out.some((op) => op.op === "reorder")) return out;
  const fitted: Op[] = [];
  for (const op of out) {
    if (op.op !== "reorder") {
      fitted.push(op);
      continue;
    }
    let now: string[] | undefined;
    try {
      now = childrenOf(applyOps(doc, fitted).doc, op.parent);
    } catch {
      now = undefined;
    }
    if (!now) continue;
    const listed = op.children.filter((c) => now!.includes(c));
    const rest = now.filter((c) => !listed.includes(c));
    fitted.push({ ...op, children: [...listed, ...rest] });
  }
  return fitted;
}

export class History {
  undoStack: Entry[] = [];
  redoStack: Entry[] = [];

  /** A local gesture happened; `inverse` takes it back. Clears redo. */
  record(inverse: Op[], key: string | null, now: number) {
    if (!inverse.length) return;
    const top = this.undoStack[this.undoStack.length - 1];
    if (key && top && top.key === key && now - top.at <= MERGE_MS) {
      // The older inverse already goes back to before the first edit of this run.
      top.at = now;
    } else {
      this.undoStack.push({ ops: inverse, key, at: now });
      if (this.undoStack.length > MAX_ENTRIES) this.undoStack.shift();
    }
    this.redoStack = [];
  }

  /** Ends merging, so the next edit starts a new entry. */
  seal() {
    const top = this.undoStack[this.undoStack.length - 1];
    if (top) top.key = null;
  }

  canUndo = () => this.undoStack.length > 0;
  canRedo = () => this.redoStack.length > 0;

  /**
   * The next entry's ops that apply to `doc` (and the doc after them), skipping entries with
   * nothing left to do. Null when the stack runs out. The caller applies them and calls
   * `pushOpposite` with their inverse.
   */
  take(dir: Direction, doc: DesignDoc): { ops: Op[]; doc: DesignDoc; skipped: number } | null {
    const stack = dir === "undo" ? this.undoStack : this.redoStack;
    let skipped = 0;
    while (stack.length) {
      const entry = stack.pop()!;
      const ops = stillValid(entry.ops, doc);
      if (!ops.length) {
        skipped++;
        continue;
      }
      try {
        return { ops, doc: applyOps(doc, ops).doc, skipped };
      } catch (e) {
        if (!(e instanceof OpError)) throw e;
        skipped++;
      }
    }
    return skipped ? { ops: [], doc, skipped } : null;
  }

  /** After an undo (or redo) was applied: its inverse goes on the other stack. */
  pushOpposite(dir: Direction, inverse: Op[], now: number) {
    if (!inverse.length) return;
    (dir === "undo" ? this.redoStack : this.undoStack).push({ ops: inverse, key: null, at: now });
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
  }
}

/** The merge key of an edit to some properties of some layers. */
export const mergeKey = (ids: readonly string[], props: readonly string[]) => `${[...ids].sort().join(",")}:${[...props].sort().join(",")}`;
