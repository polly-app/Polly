// Flipping (Shift+H, Shift+V). A layer mirrors in place by toggling its own `flipX` or `flipY`
// (and turning the other way, so it mirrors across the screen's axis, not its own). A group or a
// selection of several mirrors as one: each layer's place mirrors about the selection's centre and
// each layer toggles its own flip. Groups carry no flip, so their layers flip instead. Pure; path
// helpers kept for importing and for tools that rewrite path data.

import { normalAngle } from "../../shared/design/ops";
import { inFlow } from "../../shared/design/style";
import type { DesignDoc, Op } from "../../shared/design/types";
import { apply, type BoxOf, docBoxes, invert, union, worldCorners, worldMatrix, boundsOf, IDENTITY } from "./geom";

const COUNTS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Path data split into commands and their numbers. */
export function parsePath(d: string): { cmd: string; args: number[] }[] {
  const out: { cmd: string; args: number[] }[] = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  let cur: { cmd: string; args: number[] } | null = null;
  for (let m = re.exec(d); m; m = re.exec(d)) {
    if (m[1]) {
      cur = { cmd: m[1], args: [] };
      out.push(cur);
    } else if (cur) {
      const count = COUNTS[cur.cmd.toLowerCase()];
      if (count && cur.args.length === count) {
        // Repeated arguments: an implicit command (after M it is L).
        const cmd: string = cur.cmd === "M" ? "L" : cur.cmd === "m" ? "l" : cur.cmd;
        cur = { cmd, args: [] };
        out.push(cur);
      }
      cur.args.push(parseFloat(m[2]));
    }
  }
  return out;
}

const num = (v: number) => String(Math.round(v * 1000) / 1000);

/** Mirrors path data across the vertical (`h`) or horizontal (`v`) centre line `at` (absolute). */
export function flipPath(d: string, axis: "h" | "v", at: number): string {
  const mirror = (v: number) => 2 * at - v;
  return parsePath(d)
    .map(({ cmd, args }, i) => {
      // A path's first moveto is absolute even when written "m".
      const rel = cmd === cmd.toLowerCase() && !(i === 0 && cmd === "m");
      const c = cmd.toLowerCase();
      const a = [...args];
      const fx = (k: number) => (a[k] = rel ? -a[k] : mirror(a[k]));
      if (c === "z") return cmd;
      if (c === "h") {
        if (axis === "h") fx(0);
      } else if (c === "v") {
        if (axis === "v") fx(0);
      } else if (c === "a") {
        a[2] = -a[2];
        a[4] = a[4] ? 0 : 1;
        fx(axis === "h" ? 5 : 6);
      } else {
        for (let k = axis === "h" ? 0 : 1; k < a.length; k += 2) fx(k);
      }
      return cmd + a.map(num).join(" ");
    })
    .join("");
}

/** The layers a flip changes: groups give way to their layers (deepest first groups expanded). */
function leaves(doc: DesignDoc, ids: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (id: string) => {
    const n = doc.nodes[id];
    if (!n) return;
    if (n.type === "group") n.children.forEach(walk);
    else out.push(id);
  };
  ids.forEach(walk);
  return out;
}

/** The ops that flip layers across the screen's vertical (`h`) or horizontal (`v`) axis. */
export function flipOps(doc: DesignDoc, ids: readonly string[], axis: "h" | "v", boxOf: BoxOf = docBoxes(doc)): Op[] {
  const targets = leaves(doc, ids);
  if (!targets.length) return [];
  const box = union(ids.filter((id) => doc.nodes[id]).map((id) => boundsOf(worldCorners(doc, id, boxOf))));
  const pivot = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  const ops: Op[] = [];
  for (const id of targets) {
    const n = doc.nodes[id];
    if (n.type === "group") continue;
    const b = boxOf(id);
    const set: Record<string, unknown> = axis === "h" ? { flipX: !n.flipX } : { flipY: !n.flipY };
    if (n.rotation) set.rotation = normalAngle(-n.rotation);
    const parent = doc.nodes[n.parent];
    if (!inFlow(n, parent)) {
      const pm = parent ? worldMatrix(doc, n.parent, boxOf) : IDENTITY;
      const c = apply(worldMatrix(doc, id, boxOf), { x: b.w / 2, y: b.h / 2 });
      const mirrored = axis === "h" ? { x: 2 * pivot.x - c.x, y: c.y } : { x: c.x, y: 2 * pivot.y - c.y };
      const local = apply(invert(pm), mirrored);
      const x = Math.round((local.x - b.w / 2) * 100) / 100;
      const y = Math.round((local.y - b.h / 2) * 100) / 100;
      if (Math.abs(x - n.x) > 0.005) set.x = x;
      if (Math.abs(y - n.y) > 0.005) set.y = y;
    }
    ops.push({ op: "update", id, set });
  }
  return ops;
}
