// A staggered reveal: shows a hidden group a few materials per frame instead of all at once.
//
// Compiling a floor's programs ahead of time (floorWarmup.ts) is not the whole cost of its first
// frame on screen. The first draw of each material still sets up GPU state the compile does not
// (Metal pipeline states under ANGLE and WebKit, vertex array objects, uniform uploads), and a
// floor has dozens of materials: drawn all at once, that was a frame of several hundred ms. Here
// every mesh under the root is hidden, then they are shown again in batches, one batch per frame,
// all the meshes that share a material in the same batch. A batch is drawn on its first frame even
// where the camera does not look (frustum culling off for that frame), so the parts of the floor
// not in view from outside are first-drawn here too, not on the walk-in. A mesh is only ever
// revealed once (`seen`): showing the floor again later, or re-rendering it, costs nothing.

import type { Material, Object3D } from "three";

/** Materials whose meshes are shown per frame. */
export const REVEAL_PER_FRAME = 2;

type Drawable = Object3D & { material?: Material | Material[] };

const keyOf = (o: Drawable): string => {
  const m = o.material;
  return Array.isArray(m) ? m.map((x) => x.uuid).join(",") : (m?.uuid ?? o.uuid);
};

/** Pure: splits keyed items into batches of at most `perFrame` distinct keys, in first-seen order. */
export function revealBatches<T>(items: readonly T[], key: (t: T) => string, perFrame = REVEAL_PER_FRAME): T[][] {
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    const g = groups.get(k);
    if (g) g.push(it);
    else groups.set(k, [it]);
  }
  const out: T[][] = [];
  let batch: T[] = [];
  let keys = 0;
  for (const g of groups.values()) {
    batch.push(...g);
    if (++keys >= Math.max(1, perFrame)) {
      out.push(batch);
      batch = [];
      keys = 0;
    }
  }
  if (batch.length) out.push(batch);
  return out;
}

export class StaggeredReveal {
  private readonly seen = new WeakSet<Object3D>();
  private queue: Object3D[][] = [];
  /** The batch shown last frame, drawn with frustum culling off: its culling goes back on now. */
  private forced: { o: Object3D; culled: boolean }[] = [];

  /** True while batches are left to show. */
  get running(): boolean {
    return this.queue.length > 0;
  }

  /**
   * Hides every visible mesh under `root` that has not been revealed before and queues them. Call
   * it in the same commit that makes `root` visible, before the next frame is drawn.
   */
  start(root: Object3D): void {
    this.finish();
    const fresh: Drawable[] = [];
    root.traverseVisible((o) => {
      const d = o as Drawable;
      if (d.material && !this.seen.has(o)) fresh.push(d);
    });
    for (const o of fresh) o.visible = false;
    this.queue = revealBatches(fresh, keyOf);
  }

  /** Shows the next batch. Returns true when nothing is left. */
  step(): boolean {
    this.restoreCulling();
    const batch = this.queue.shift();
    if (batch) {
      this.show(batch);
      for (const o of batch) {
        this.forced.push({ o, culled: o.frustumCulled });
        o.frustumCulled = false;
      }
    }
    return this.queue.length === 0 && this.forced.length === 0;
  }

  /** True while batches are left to show, or the last one still has its culling off. */
  get busy(): boolean {
    return this.queue.length > 0 || this.forced.length > 0;
  }

  /** Shows everything still queued at once (the player walked in mid-reveal). */
  finish(): void {
    this.restoreCulling();
    for (const batch of this.queue) this.show(batch);
    this.queue = [];
  }

  private restoreCulling() {
    for (const f of this.forced) f.o.frustumCulled = f.culled;
    this.forced = [];
  }

  private show(batch: Object3D[]) {
    for (const o of batch) {
      o.visible = true;
      this.seen.add(o);
    }
  }
}
