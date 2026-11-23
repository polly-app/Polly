// Where labels and numbered arrows sit in the world, and how the camera frames the scene. Pure.

import type { Scene } from "./builder";
import { visible } from "./builder";
import { resolve, type Overrides } from "./bindings";
import type { Vec3 } from "./guards";

export type Pin = { key: string; text: string; at: Vec3; n?: number };

/** One pin per label (above its part) and per 3D arrow (at its middle, numbered in order). */
export function pinsFor(scene: Scene, shown: number, overrides: Overrides): Pin[] {
  const byId = new Map(scene.parts.map((p) => [p.id, p]));
  const out: Pin[] = [];
  scene.labels.forEach((l, i) => {
    const p = byId.get(l.part);
    if (!p || !visible(l, shown) || !visible(p, shown)) return;
    const r = resolve(p, overrides.get(p.id));
    if (!r.visible) return;
    out.push({ key: `l${i}`, text: l.text, at: [r.pos[0], r.pos[1] + (p.size[1] * r.scale) / 2 + 0.15, r.pos[2]] });
  });
  let n = 0;
  scene.arrows.forEach((a, i) => {
    if (a.from.length !== 3) return;
    n++;
    if (!visible(a, shown)) return;
    out.push({ key: `a${i}`, text: a.text, n, at: [(a.from[0] + a.to[0]) / 2, (a.from[1] + a.to[1]) / 2, (a.from[2] + a.to[2]) / 2] });
  });
  return out;
}

/** The point to orbit and how far back to stand: all parts count, so the view does not jump per step. */
export function fitCamera(scene: Scene): { target: Vec3; distance: number } {
  const pts: Vec3[] = scene.parts.map((p) => p.pos);
  scene.arrows.forEach((a) => a.from.length === 3 && pts.push(a.from as Vec3, a.to as Vec3));
  scene.anims.forEach((a) => a.type === "flow" && pts.push(...a.path));
  if (!pts.length) return { target: [0, 0, 0], distance: 6 };
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) {
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], p[i]);
      hi[i] = Math.max(hi[i], p[i]);
    }
  }
  const size = scene.parts.reduce((m, p) => Math.max(m, ...p.size), 0);
  const target: Vec3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + size / 2;
  return { target, distance: Math.min(60, Math.max(3, radius * 2.1)) };
}
