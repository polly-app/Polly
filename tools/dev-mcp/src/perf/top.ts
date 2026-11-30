// perf_top's grouping: the page counts draws per object (web/src/office/dev/drawTop.ts); this
// folds those records into groups by a key and ranks them. Pure, for tests.

import type { DrawCounts, DrawRecord } from "../page/hook.ts";

export const GROUP_BY = ["object", "name", "parent", "material", "geometry"] as const;
export type GroupBy = (typeof GROUP_BY)[number];

/** One group, per frame (averaged over the frames counted). */
export type DrawGroup = {
  key: string;
  name: string;
  path: string;
  material: string;
  objects: number;
  instances: number;
  calls: number;
  shadowCalls: number;
  otherCalls: number;
  tris: number;
  shadowTris: number;
  otherTris: number;
  visible: boolean;
  inFrustum: boolean | null;
  pos: [number, number, number];
  where: string;
  hint?: string;
};

const unnamed = (r: DrawRecord) => `(unnamed ${r.type})`;

/** The group key of a record. */
export function keyOf(r: DrawRecord, by: GroupBy): string {
  switch (by) {
    case "object":
      return `#${r.id}`;
    case "name":
      return r.name || unnamed(r);
    case "parent":
      return r.parent || r.name || "(scene)";
    case "material":
      return r.materials.join("+") || "(none)";
    case "geometry":
      return r.geometry || "(none)";
  }
}

const sum = (c: DrawCounts) => c.main + c.shadow + c.other;
const r1 = (n: number) => Math.round(n * 10) / 10;
export const whereText = (r: Pick<DrawRecord, "building" | "floor">): string =>
  r.building === "outdoors" ? "outdoors" : r.floor === null ? r.building : `${r.building} floor ${r.floor}`;

/**
 * Records folded by `by`, numbers per frame. Name, path, material and place come from the group's
 * heaviest member (by calls); `visible` is true when any member is shown.
 */
export function groupDraws(records: readonly DrawRecord[], by: GroupBy, frames: number): DrawGroup[] {
  const f = Math.max(1, frames);
  const groups = new Map<string, { members: DrawRecord[]; calls: DrawCounts; tris: DrawCounts }>();
  for (const r of records) {
    const k = keyOf(r, by);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { members: [], calls: { main: 0, shadow: 0, other: 0 }, tris: { main: 0, shadow: 0, other: 0 } }));
    g.members.push(r);
    for (const p of ["main", "shadow", "other"] as const) {
      g.calls[p] += r.calls[p];
      g.tris[p] += r.tris[p];
    }
  }
  return [...groups.entries()].map(([key, g]) => {
    const top = g.members.reduce((a, b) => (sum(b.calls) > sum(a.calls) ? b : a));
    const instances = g.members.reduce((n, m) => n + m.instances, 0);
    const out: DrawGroup = {
      key,
      name: top.name || unnamed(top),
      path: top.path,
      material: top.materials.join("+"),
      objects: g.members.length,
      instances,
      calls: r1(sum(g.calls) / f),
      shadowCalls: r1(g.calls.shadow / f),
      otherCalls: r1(g.calls.other / f),
      tris: Math.round(sum(g.tris) / f),
      shadowTris: Math.round(g.tris.shadow / f),
      otherTris: Math.round(g.tris.other / f),
      visible: g.members.some((m) => m.visible),
      inFrustum: g.members.some((m) => m.inFrustum === true) ? true : g.members.every((m) => m.inFrustum === null) ? null : false,
      pos: top.pos,
      where: whereText(top),
    };
    // One geometry drawn by many separate objects is the instancing case (#3d-performance rule 14).
    if (by === "geometry" && g.members.length > 2 && g.members.every((m) => m.instances === 1))
      out.hint = `${g.members.length} separate objects draw this geometry: an InstancedMesh would make it one call per pass`;
    return out;
  });
}

/** The top `n` groups by calls and by triangles (ties broken by the other number, then key). */
export function topDraws(records: readonly DrawRecord[], opts: { by: GroupBy; n: number; frames: number }) {
  const groups = groupDraws(records, opts.by, opts.frames);
  const byCalls = [...groups].sort((a, b) => b.calls - a.calls || b.tris - a.tris || a.key.localeCompare(b.key)).slice(0, opts.n);
  const byTriangles = [...groups].sort((a, b) => b.tris - a.tris || b.calls - a.calls || a.key.localeCompare(b.key)).slice(0, opts.n);
  return { groups: groups.length, byCalls, byTriangles };
}

/** A group row for the tool result: zero side counts and redundant fields dropped. */
export function compactGroup(g: DrawGroup): Record<string, unknown> {
  const out: Record<string, unknown> = { key: g.key };
  if (g.name !== g.key) out.name = g.name;
  if (g.path && g.path !== g.name) out.path = g.path;
  if (g.material && g.material !== g.key) out.material = g.material;
  if (g.objects > 1) out.objects = g.objects;
  if (g.instances > g.objects) out.instances = g.instances;
  out.calls = g.calls;
  if (g.shadowCalls) out.shadowCalls = g.shadowCalls;
  if (g.otherCalls) out.otherCalls = g.otherCalls;
  out.tris = g.tris;
  if (g.shadowTris) out.shadowTris = g.shadowTris;
  if (g.otherTris) out.otherTris = g.otherTris;
  if (!g.visible) out.visible = false;
  if (g.inFrustum === false) out.inFrustum = false;
  out.pos = g.pos;
  out.where = g.where;
  if (g.hint) out.hint = g.hint;
  return out;
}

/** Per-frame totals by pass. */
export function perFrame(t: { calls: DrawCounts; tris: DrawCounts }, frames: number) {
  const f = Math.max(1, frames);
  return {
    calls: { all: r1(sum(t.calls) / f), main: r1(t.calls.main / f), shadow: r1(t.calls.shadow / f), other: r1(t.calls.other / f) },
    tris: { all: Math.round(sum(t.tris) / f), main: Math.round(t.tris.main / f), shadow: Math.round(t.tris.shadow / f), other: Math.round(t.tris.other / f) },
  };
}
