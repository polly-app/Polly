// Oval ring pendants over the meeting tables: a black ring hung on three cables, its underside a
// continuous strip of light. Emissive only (no live light), merged per floor into two meshes (the
// rings and cables, and the light strips), so a floor's meeting rooms cost two draw calls. Hidden
// with the ceiling in the Dollhouse.
//
// The office floors' meeting rooms move from floor to floor, so their pendants' light is not in the
// shared lightmap; the glowing strip carries the look.

import { useMemo } from "react";
import { BoxGeometry, type BufferGeometry, CatmullRomCurve3, Path, Shape, ShapeGeometry, TubeGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { floorY } from "./dimensions";
import { isHq } from "./building";
import { clearHeight } from "./shell";
import { shellMaterial } from "./shellMaterials";
import type { Theme } from "./themes";
import type { FloorLayout } from "./types";

/** The ring: half its length and width (an oval over a 2.4 x 1.2 m table), tube, height of its underside. */
export const RING = { a: 0.95, b: 0.42, tube: 0.03, band: 0.05, low: 1.95 } as const;

/** The oval in the ring's own frame, long side along x. */
const OVAL = new CatmullRomCurve3(
  Array.from({ length: 48 }, (_, i) => {
    const t = (i / 48) * Math.PI * 2;
    return new Vector3(Math.cos(t) * RING.a, 0, Math.sin(t) * RING.b);
  }),
  true,
);

/** The light band under the ring: a flat oval strip facing down, `RING.band` wide. */
function bandGeometry(): ShapeGeometry {
  const n = 96;
  const pts = (k: number) => Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    return [Math.cos(t) * (RING.a + k), Math.sin(t) * (RING.b + k)] as const;
  });
  const outer = new Shape();
  pts(RING.band / 2).forEach(([x, z], i) => (i ? outer.lineTo(x, z) : outer.moveTo(x, z)));
  const hole = new Path();
  pts(-RING.band / 2).forEach(([x, z], i) => (i ? hole.lineTo(x, z) : hole.moveTo(x, z)));
  outer.holes.push(hole);
  // Shape x, y to HQ x, z, facing down.
  return new ShapeGeometry(outer, 1).rotateX(Math.PI / 2);
}

type Parts = { body: BufferGeometry | null; glow: BufferGeometry | null };
const cache = new WeakMap<FloorLayout, Parts>();

const soup = (parts: BufferGeometry[]): BufferGeometry | null => {
  if (parts.length === 0) return null;
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of flat) {
    g.deleteAttribute("uv");
  }
  const out = mergeGeometries(flat);
  for (const g of [...parts, ...flat]) g.dispose();
  return out;
};

/** How far under a studio's ceiling its rings hang. */
const STUDIO_RING_DROP = 1.1;

/**
 * Height of a ring's underside under a ceiling `ceiling` high: `RING.low` in the HQ; in a studio's
 * tall storey, higher, clear over the tops of the wall screens (so a ring over the shared table
 * never crosses the posters screen behind it).
 */
export const ringLow = (ceiling: number): number => (isHq() ? RING.low : Math.max(RING.low, ceiling - STUDIO_RING_DROP));

/** The pendants of a layout's meeting tables, in HQ-local x, z, resting on the floor (y = 0). */
export function ringPendantGeometry(layout: FloorLayout): Parts {
  const hit = cache.get(layout);
  if (hit) return hit;
  const ceiling = clearHeight(layout.level);
  const body: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];
  const y = ringLow(ceiling) + RING.tube;
  for (const p of layout.furniture) {
    if (p.type !== "meetingTable") continue;
    const yaw = (p.rot * Math.PI) / 2;
    body.push(new TubeGeometry(OVAL, 96, RING.tube, 8, true).rotateY(yaw).translate(p.x, y, p.z));
    // The light: a flat band under the ring, seen from below as a continuous bright line.
    glow.push(bandGeometry().rotateY(yaw).translate(p.x, y - RING.tube - 0.002, p.z));
    // Three cables: two at the ends of the long axis, one at the near side.
    for (const [u, v] of [[RING.a * 0.7, RING.b * 0.71], [-RING.a * 0.7, RING.b * 0.71], [0, -RING.b]] as const) {
      const x = p.x + Math.cos(yaw) * u + Math.sin(yaw) * v;
      const z = p.z - Math.sin(yaw) * u + Math.cos(yaw) * v;
      body.push(new BoxGeometry(0.004, ceiling - y, 0.004).translate(x, (y + ceiling) / 2, z));
    }
  }
  const out = { body: soup(body), glow: soup(glow) };
  cache.set(layout, out);
  return out;
}

export function RingPendants({ layout, theme, dollhouse }: { layout: FloorLayout; theme: Theme; dollhouse: boolean }) {
  const { body, glow } = useMemo(() => ringPendantGeometry(layout), [layout]);
  const y = floorY(layout.level, 0);
  if (!body && !glow) return null;
  return (
    <group visible={!dollhouse} position={[0, y, 0]}>
      {body && <mesh geometry={body} material={shellMaterial(theme, "dark")} />}
      {glow && <mesh geometry={glow} material={shellMaterial(theme, "glow")} />}
    </group>
  );
}
