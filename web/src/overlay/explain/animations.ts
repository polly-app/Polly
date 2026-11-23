// The closed set of animations, as pure functions of time. The render loop calls these only while
// the card is open and an animation has started; nothing here knows about Three.js.

import type { AnimLine, Vec3 } from "./guards";
import { visible } from "./builder";

type Path = readonly (readonly number[])[];

/** A spin of `speed` radians a second, as degrees to add to the part's rotation. */
export const spinDegrees = (speed: number, t: number) => ((speed * t) / Math.PI) * 180;

/** A point along a polyline by arc length. `u` is 0 to 1; outside it wraps (loop) or clamps. */
export function along(path: Path, u: number, loop: boolean): Vec3 {
  const f = loop ? ((u % 1) + 1) % 1 : Math.min(1, Math.max(0, u));
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const l = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]);
    lens.push(l);
    total += l;
  }
  if (total === 0) return [path[0][0], path[0][1], path[0][2]];
  let d = f * total;
  for (let i = 0; i < lens.length; i++) {
    if (d <= lens[i] || i === lens.length - 1) {
      const k = lens[i] === 0 ? 0 : Math.min(1, d / lens[i]);
      const a = path[i];
      const b = path[i + 1];
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    }
    d -= lens[i];
  }
  const last = path[path.length - 1];
  return [last[0], last[1], last[2]];
}

export const moveAlong = (a: Extract<AnimLine, { type: "move-along" }>, t: number) => along(a.path, t / a.duration, a.loop);

/** A scale from `min` to `max` and back every `period` seconds, starting at `min`. */
export const pulse = (a: Extract<AnimLine, { type: "pulse" }>, t: number) => a.min + (a.max - a.min) * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / a.period));

/** Where each mark of a `flow` is. Marks are spread evenly and drift along the path at `speed`. */
export function flowMarks(a: Extract<AnimLine, { type: "flow" }>, t: number): Vec3[] {
  return Array.from({ length: a.count }, (_, i) => along(a.path, i / a.count + t * a.speed * 0.25, true));
}

/** The animations whose step has been reached. */
export const startedAnims = (anims: AnimLine[], shown: number) => anims.filter((a) => visible(a, shown));

/**
 * `always` only while something moves: a started animation, a drag, or a drag-rotate. Otherwise
 * `demand`: the page draws on a change and sits still, so a still card costs nothing.
 */
export function frameMode(o: { anims: AnimLine[]; shown: number; dragging: boolean; open: boolean }): "always" | "demand" {
  return o.open && (o.dragging || startedAnims(o.anims, o.shown).length > 0) ? "always" : "demand";
}
