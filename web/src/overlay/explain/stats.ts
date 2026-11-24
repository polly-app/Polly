// A count of the draw calls a card's 3D stage makes, from the scene's data: one per shown part,
// two per 3D arrow (shaft and head), one per started `flow` (an instanced mesh). Spin, pulse and
// move-along draw nothing of their own. The headless-Chrome check compares this with `gl.info`.

import type { Overrides } from "./bindings";
import { resolve } from "./bindings";
import { visible, type Scene } from "./builder";
import { startedAnims } from "./animations";

export function drawCalls(scene: Scene, shown: number, overrides: Overrides = new Map(), withAnims = true): number {
  const parts = scene.parts.filter((p) => visible(p, shown) && resolve(p, overrides.get(p.id)).visible).length;
  const arrows = scene.arrows.filter((a) => a.from.length === 3 && visible(a, shown)).length * 2;
  const flows = withAnims ? startedAnims(scene.anims, shown).filter((a) => a.type === "flow").length : 0;
  return parts + arrows + flows;
}
