// Geometry for each part shape, from data. Built once per distinct shape and shared, so a hundred
// identical bolts are one geometry. `size` scales a unit shape; a tube bakes its radius instead
// (scaling a curve would scale its path), and lathe and extrude take their points as given.

import { BufferGeometry, CapsuleGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, ExtrudeGeometry, LatheGeometry, Shape as Outline, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, BoxGeometry } from "three";
import type { PartLine, Vec3 } from "./guards";

const key = (p: PartLine) => `${p.shape}|${p.points ? JSON.stringify(p.points) : ""}|${p.depth ?? ""}|${p.shape === "tube" ? p.size[0] : ""}`;
const cache = new Map<string, BufferGeometry>();

function build(p: PartLine): BufferGeometry {
  switch (p.shape) {
    case "sphere":
      return new SphereGeometry(0.5, 20, 14);
    case "box":
      return new BoxGeometry(1, 1, 1);
    case "cylinder":
      return new CylinderGeometry(0.5, 0.5, 1, 20);
    case "capsule":
      return new CapsuleGeometry(0.25, 0.5, 4, 12);
    case "cone":
      return new ConeGeometry(0.5, 1, 20);
    case "torus":
      return new TorusGeometry(0.35, 0.15, 10, 24);
    case "tube": {
      const curve = new CatmullRomCurve3((p.points ?? []).map((q) => new Vector3(q[0], q[1], q[2])));
      return new TubeGeometry(curve, Math.min(64, (p.points?.length ?? 2) * 8), Math.max(0.005, p.size[0] / 2), 8, false);
    }
    case "lathe":
      return new LatheGeometry((p.points ?? []).map((q) => new Vector2(Math.max(0, q[0]), q[1])), 20);
    case "extrude": {
      const pts = p.points ?? [];
      const shape = new Outline(pts.map((q) => new Vector2(q[0], q[1])));
      const g = new ExtrudeGeometry(shape, { depth: p.depth ?? 1, bevelEnabled: false });
      g.translate(0, 0, -(p.depth ?? 1) / 2);
      return g;
    }
  }
}

export function geometryFor(p: PartLine): BufferGeometry {
  const k = key(p);
  let g = cache.get(k);
  if (!g) {
    g = build(p);
    cache.set(k, g);
  }
  return g;
}

/** The scale a part's mesh takes before any control (a tube has its size baked in). */
export const baseScale = (p: PartLine): Vec3 => (p.shape === "tube" ? [1, 1, 1] : p.size);

export function disposeGeometry(): void {
  cache.forEach((g) => g.dispose());
  cache.clear();
}

export const geometryCount = () => cache.size;
