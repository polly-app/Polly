// Live editing against the backend: the confirmed document (as of `rev`) plus this editor's own
// batches still on their way. The view the user sees is the confirmed document with the pending
// batches applied on top. Pure state; the editor does the sending (`useSync` in DesignEditor).
//
//   - A local batch applies at once to the view and joins `pending` (sent in order, one at a time).
//   - Every confirmed batch (the backend's answer, or a `design.ops` event) is keyed by its rev
//     and applied to the confirmed document in rev order. Our own batch leaves `pending`; someone
//     else's is applied under the pending ones, which are re-applied on top (a pending batch that
//     no longer applies is dropped and reported).
//   - Revs that skip ahead mean a missed batch: `gap()` turns true and the editor reloads the file.
//
// Batches carry real ids only (`materialize`), so the backend creates the same ids the editor
// already shows, and later batches can name them.

import { applyOps, randomId, type IdGen, OpError, TEMP_ID } from "../../shared/design/ops";
import type { DesignDoc, NodeInput, Op } from "../../shared/design/types";

export type Batch = { batchId: string; ops: Op[] };
export type Outcome = {
  /** The view changed (someone else's batch, or a dropped one). */
  changed: boolean;
  /** Own batches that no longer applied and were dropped. */
  dropped: Batch[];
  /** The confirmed document could not take a confirmed batch: reload the file. */
  reload: boolean;
};

/**
 * The batch with every temporary id ("$hero") replaced by a new real id, and every created node
 * (nested children too), page and reference given an explicit id. Does not change `ops`.
 */
export function materialize(ops: readonly Op[], gen: IdGen = randomId): { ops: Op[]; ids: Record<string, string> } {
  const ids: Record<string, string> = {};
  const fresh = (given: unknown): string => {
    if (typeof given === "string" && TEMP_ID.test(given)) {
      ids[given] ??= gen();
      return ids[given];
    }
    if (typeof given === "string" && given) return given;
    return gen();
  };
  const real = (id: string) => (TEMP_ID.test(id) ? (ids[id] ?? id) : id);
  const nodeIds = (n: NodeInput): NodeInput => {
    const out: NodeInput = { ...n, id: fresh(n.id) };
    if (n.children) out.children = n.children.map(nodeIds);
    return out;
  };
  const out: Op[] = ops.map((op) => {
    switch (op.op) {
      case "create": {
        const node = nodeIds(op.node);
        return { ...op, parent: real(op.parent), node };
      }
      case "update":
      case "delete":
        return { ...op, id: real(op.id) };
      case "move":
        return { ...op, id: real(op.id), parent: real(op.parent) };
      case "reorder":
        return { ...op, parent: real(op.parent), children: op.children.map(real) };
      case "page.create":
        return { ...op, page: { ...op.page, id: fresh(op.page.id) } };
      case "page.update":
      case "page.delete":
      case "page.move":
        return { ...op, id: real(op.id) };
      case "ref.add":
        return { ...op, ref: { ...op.ref, id: fresh(op.ref.id) } };
      case "ref.update":
      case "ref.remove":
        return { ...op, id: real(op.id) };
      default:
        return op;
    }
  });
  // A temp id named before its create (in a parent field) is resolved by a second pass.
  const second = out.map((op) => {
    switch (op.op) {
      case "create":
        return { ...op, parent: real(op.parent) };
      case "update":
      case "delete":
        return { ...op, id: real(op.id) };
      case "move":
        return { ...op, id: real(op.id), parent: real(op.parent) };
      case "reorder":
        return { ...op, parent: real(op.parent), children: op.children.map(real) };
      default:
        return op;
    }
  });
  return { ops: second, ids };
}

/**
 * Whether a batch creates layers, pages or references without real ids (none, or temporary
 * "$" ones): only the backend knows which ids they got.
 */
export function needsServerIds(ops: readonly Op[]): boolean {
  const bad = (id: unknown) => typeof id !== "string" || !id || TEMP_ID.test(id);
  const node = (n: NodeInput): boolean => bad(n.id) || (n.children ?? []).some(node);
  return ops.some((op) => (op.op === "create" ? node(op.node) : op.op === "page.create" ? bad(op.page.id) : op.op === "ref.add" ? bad(op.ref.id) : false));
}

export class SyncState {
  confirmed: DesignDoc;
  rev: number;
  pending: Batch[] = [];
  view: DesignDoc;
  /** Confirmed batches that arrived ahead of their turn, by rev. */
  private ahead = new Map<number, Batch>();

  constructor(doc: DesignDoc, rev: number) {
    this.confirmed = doc;
    this.view = doc;
    this.rev = rev;
  }

  /** Starts over from a freshly loaded file; pending batches are forgotten. */
  reset(doc: DesignDoc, rev: number) {
    this.confirmed = doc;
    this.view = doc;
    this.rev = rev;
    this.pending = [];
    this.ahead.clear();
  }

  /** Applies a local batch (real ids only) to the view. Throws `OpError` when it is refused. */
  local(batch: Batch): DesignDoc {
    this.view = applyOps(this.view, batch.ops).doc;
    this.pending.push(batch);
    return this.view;
  }

  /** The backend took our batch as `rev`. */
  acked(batchId: string, rev: number): Outcome {
    const batch = this.pending.find((b) => b.batchId === batchId);
    if (!batch || rev <= this.rev) return { changed: false, dropped: [], reload: false };
    this.ahead.set(rev, batch);
    return this.drain();
  }

  /** A `design.ops` event: someone's batch (maybe our own echo) at `rev`. */
  remote(event: { rev: number; ops: Op[]; batchId: string }): Outcome {
    if (event.rev <= this.rev) return { changed: false, dropped: [], reload: false };
    if (!this.ahead.has(event.rev)) this.ahead.set(event.rev, { batchId: event.batchId, ops: event.ops });
    return this.drain();
  }

  /** The backend refused our batch: it and every later pending batch (built on it) are dropped. */
  refused(batchId: string): Outcome {
    const at = this.pending.findIndex((b) => b.batchId === batchId);
    if (at < 0) return { changed: false, dropped: [], reload: false };
    const dropped = this.pending.splice(at);
    this.rebuild();
    return { changed: true, dropped, reload: true };
  }

  /** Confirmed batches are waiting for a rev that has not come. */
  gap(): boolean {
    return this.ahead.size > 0 && !this.ahead.has(this.rev + 1);
  }

  /** The next pending batch not yet sent, after `sent` (ids of sent ones). */
  nextToSend(sent: ReadonlySet<string>): Batch | undefined {
    return this.pending.find((b) => !sent.has(b.batchId));
  }

  private drain(): Outcome {
    let foreign = false;
    for (let next = this.ahead.get(this.rev + 1); next; next = this.ahead.get(this.rev + 1)) {
      const isOwn = this.pending.some((b) => b.batchId === next!.batchId);
      // Someone else's new layers without their ids: applying here would make other ids than the
      // file has. Load the file instead.
      if (!isOwn && needsServerIds(next.ops)) return { changed: false, dropped: [], reload: true };
      this.ahead.delete(this.rev + 1);
      try {
        this.confirmed = applyOps(this.confirmed, next.ops).doc;
      } catch (e) {
        if (!(e instanceof OpError)) throw e;
        return { changed: false, dropped: [], reload: true };
      }
      this.rev++;
      const own = this.pending.findIndex((b) => b.batchId === next!.batchId);
      if (own === 0) this.pending.shift();
      else {
        if (own > 0) this.pending.splice(own, 1);
        foreign = true;
      }
    }
    if (!foreign) {
      if (!this.pending.length) this.view = this.confirmed;
      return { changed: false, dropped: [], reload: false };
    }
    const dropped = this.rebuild();
    return { changed: true, dropped, reload: false };
  }

  /** The view again: confirmed plus the pending batches that still apply. */
  private rebuild(): Batch[] {
    const dropped: Batch[] = [];
    let view = this.confirmed;
    this.pending = this.pending.filter((b) => {
      try {
        view = applyOps(view, b.ops).doc;
        return true;
      } catch (e) {
        if (!(e instanceof OpError)) throw e;
        dropped.push(b);
        return false;
      }
    });
    this.view = view;
    return dropped;
  }
}
