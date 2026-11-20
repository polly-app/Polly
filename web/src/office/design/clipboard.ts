// Copy and paste of layers. Copied layers go to the system clipboard as a small JSON payload with
// a marker, so they paste between design files (and survive a trip through other apps as text).
// Pasting turns a payload back into `create` ops with fresh ids. Pure.

import { clone, randomId, type IdGen } from "../../shared/design/ops";
import type { DesignDoc, DesignNode, NodeInput, Op } from "../../shared/design/types";
import { roots } from "./hit";

export const MARKER = "polly-design/1";

export type ClipItem = {
  /** The layer, children nested, without id or parent. */
  node: NodeInput;
  /** The parent it was copied from (to paste in place when that parent is the target). */
  from: string;
};
export type ClipPayload = { marker: typeof MARKER; items: ClipItem[] };

/** A node as a create op's input: children nested, no id or parent. */
export function nodeInput(doc: DesignDoc, id: string): NodeInput {
  const { id: _id, parent: _parent, children, ...rest } = doc.nodes[id] as DesignNode & { children?: string[] };
  const out = clone(rest) as NodeInput;
  if (children) out.children = children.filter((c) => doc.nodes[c]).map((c) => nodeInput(doc, c));
  return out;
}

/** The payload for the selected layers, in back-to-front order within each parent. */
export function copyPayload(doc: DesignDoc, ids: readonly string[]): ClipPayload {
  const top = roots(doc, ids);
  const order = (id: string) => {
    const parent = doc.nodes[id].parent;
    const list = doc.nodes[parent] && "children" in doc.nodes[parent] ? (doc.nodes[parent] as { children: string[] }).children : (doc.pages.find((p) => p.id === parent)?.children ?? []);
    return list.indexOf(id);
  };
  top.sort((a, b) => order(a) - order(b));
  return { marker: MARKER, items: top.map((id) => ({ node: nodeInput(doc, id), from: doc.nodes[id].parent })) };
}

export const serialize = (p: ClipPayload): string => JSON.stringify(p);

/** A payload from clipboard text, or null when the text is not one. */
export function parsePayload(text: string): ClipPayload | null {
  if (!text || !text.includes(MARKER)) return null;
  try {
    const p = JSON.parse(text.trim()) as Partial<ClipPayload>;
    if (p.marker !== MARKER || !Array.isArray(p.items)) return null;
    const items = p.items.filter((i): i is ClipItem => !!i && typeof i === "object" && !!i.node && typeof i.node === "object" && typeof (i.node as NodeInput).type === "string");
    return items.length ? { marker: MARKER, items: items.map((i) => ({ node: i.node, from: typeof i.from === "string" ? i.from : "" })) } : null;
  } catch {
    return null;
  }
}

function withIds(node: NodeInput, gen: IdGen): NodeInput {
  const out: NodeInput = { ...node, id: gen() };
  if (node.children) out.children = node.children.map((c) => withIds(c, gen));
  return out;
}

export type PastePlan = {
  /** Where the layers go. */
  parent: string;
  /** Added to every pasted layer's x and y. */
  dx: number;
  dy: number;
  /** Where in the parent's list they go (end when absent). */
  index?: number;
};

/** Create ops for a payload, every node with a fresh id; `ids` are the pasted top-level layers. */
export function pasteOps(payload: ClipPayload, plan: PastePlan, gen: IdGen = randomId): { ops: Op[]; ids: string[] } {
  const ops: Op[] = [];
  const ids: string[] = [];
  payload.items.forEach((item, i) => {
    const node = withIds(item.node, gen);
    node.x = ((node.x as number | undefined) ?? 0) + plan.dx;
    node.y = ((node.y as number | undefined) ?? 0) + plan.dy;
    ids.push(node.id as string);
    ops.push({ op: "create", parent: plan.parent, node, ...(plan.index === undefined ? {} : { index: plan.index + i }) });
  });
  return { ops, ids };
}

/** The axis-aligned box of a payload's top-level layers in their own parent's space. */
export function payloadBox(payload: ClipPayload): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const { node } of payload.items) {
    const x = (node.x as number) ?? 0;
    const y = (node.y as number) ?? 0;
    const w = (node.w as number) ?? 0;
    const h = (node.h as number) ?? 0;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + w);
    y1 = Math.max(y1, y + h);
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
}

/** Text from another app as a text layer. */
export function textNode(text: string): NodeInput {
  const t = text.replace(/\r\n?/g, "\n").slice(0, 20000);
  return { type: "text", text: t, name: t.trim().split("\n")[0].slice(0, 40) || "Text" };
}
