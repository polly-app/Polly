// Test helper: a breadth-first flood fill over a layout on a regular grid.
import { isWalkableIn } from "../../interiorWalkable";
import type { FloorLayout } from "../../types";

/** True when `to` can be reached from `from` by 8-connected steps over points walkable at `margin`. */
export function findPathBfs(
  layout: FloorLayout,
  from: readonly [number, number],
  to: readonly [number, number],
  step = 0.2,
  margin = 0.4,
): boolean {
  const key = (i: number, j: number) => `${i},${j}`;
  const ti = Math.round((to[0] - from[0]) / step);
  const tj = Math.round((to[1] - from[1]) / step);
  const seen = new Set([key(0, 0)]);
  const queue: [number, number][] = [[0, 0]];
  while (queue.length) {
    const [i, j] = queue.shift()!;
    if (i === ti && j === tj) return true;
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = i + di;
        const nj = j + dj;
        const k = key(ni, nj);
        if (seen.has(k)) continue;
        if (!isWalkableIn(layout, from[0] + ni * step, from[1] + nj * step, margin)) continue;
        seen.add(k);
        queue.push([ni, nj]);
      }
  }
  return false;
}
