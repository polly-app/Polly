// What a click on the canvas selects. Pure: the editor asks the browser which node elements are
// under the pointer (`elementsFromPoint`, topmost first) and these rules pick the layer.
//
//   - Hidden and locked layers (or ones under a hidden or locked parent) are skipped.
//   - A click picks the layer whose parent is the deepest open scope on the hit's ancestor chain.
//     Open scopes: the page, every top-level frame (a screen's direct children are picked
//     straight away), the selection's parents and their ancestors (so siblings of a selected layer
//     are picked directly), and the scope entered by double-click. A group is picked whole until
//     it is entered.
//   - Cmd-click (deep) picks the hit layer itself.

import type { DesignDoc } from "../../shared/design/types";

export type HitContext = {
  selection: readonly string[];
  /** The container entered by double-click (or Enter), if any. */
  entered: string | null;
  /** Cmd-click: the deepest layer. */
  deep: boolean;
};

/** The node and its ancestors, top-level first. */
export function ancestry(doc: DesignDoc, id: string): string[] {
  const chain: string[] = [];
  for (let at: string | undefined = id; at && doc.nodes[at]; at = doc.nodes[at].parent) chain.unshift(at);
  return chain;
}

/** Whether a layer can be picked on the canvas: it and every ancestor are visible and unlocked. */
export function pickable(doc: DesignDoc, id: string): boolean {
  for (let at: string | undefined = id; at && doc.nodes[at]; at = doc.nodes[at].parent) {
    const n = doc.nodes[at];
    if (!n.visible || n.locked) return false;
  }
  return !!doc.nodes[id];
}

/** The containers open for picking, given the selection and the entered scope. */
export function openScopes(doc: DesignDoc, ctx: Pick<HitContext, "selection" | "entered">): Set<string> {
  const open = new Set<string>();
  for (const id of ctx.selection) {
    const parent = doc.nodes[id]?.parent;
    if (parent) for (const a of ancestry(doc, parent)) open.add(a);
  }
  if (ctx.entered && doc.nodes[ctx.entered]) for (const a of ancestry(doc, ctx.entered)) open.add(a);
  return open;
}

/** The layer one hit node selects, or null. */
export function pickFrom(doc: DesignDoc, hit: string, ctx: HitContext, open = openScopes(doc, ctx)): string | null {
  if (!doc.nodes[hit]) return null;
  if (ctx.deep) return hit;
  const chain = ancestry(doc, hit);
  // chain[0] is top-level. Find the deepest container on the chain that is open; pick its child.
  let pick = chain[0];
  for (let i = 0; i < chain.length - 1; i++) {
    const n = doc.nodes[chain[i]];
    const scope = (i === 0 && n.type === "frame") || open.has(chain[i]);
    if (scope) pick = chain[i + 1];
  }
  return pick;
}

/**
 * The layer a click selects, from the ids under the pointer (topmost first; repeats and
 * non-layers are ignored), or null for empty canvas.
 */
export function pick(doc: DesignDoc, hits: readonly string[], ctx: HitContext): string | null {
  const open = openScopes(doc, ctx);
  for (const hit of hits) {
    if (!pickable(doc, hit)) continue;
    const id = pickFrom(doc, hit, ctx, open);
    if (id && pickable(doc, id)) return id;
  }
  return null;
}

/** The layer a double-click on `current` goes into: the next layer down the hit's chain. */
export function enterTarget(doc: DesignDoc, current: string, hits: readonly string[]): string | null {
  for (const hit of hits) {
    if (!pickable(doc, hit)) continue;
    const chain = ancestry(doc, hit);
    const at = chain.indexOf(current);
    if (at >= 0 && at < chain.length - 1) return chain[at + 1];
  }
  return null;
}

/** Whether a node is a container that holds layers (a frame or a group). */
export const isContainer = (doc: DesignDoc, id: string) => {
  const t = doc.nodes[id]?.type;
  return t === "frame" || t === "group";
};

/** The ids among `ids` that are not under another id in the list (a selection's roots). */
export function roots(doc: DesignDoc, ids: readonly string[]): string[] {
  const set = new Set(ids);
  return ids.filter((id) => {
    for (let at = doc.nodes[id]?.parent; at && doc.nodes[at]; at = doc.nodes[at].parent) if (set.has(at)) return false;
    return !!doc.nodes[id];
  });
}
