// The selection rule of the interior's detail culling. Pure: no React, Three.js or DOM imports.

/**
 * Which instances to keep. `centers` holds `n` (x, z) pairs, interleaved. An instance is kept
 * when the nearest point of its bounding circle is within `dist` of the player at (px, pz):
 * max(0, hypot(x - px, z - pz) - radius) <= dist. Returns the kept indices in ascending order.
 */
export function selectVisible(centers: Float32Array, n: number, px: number, pz: number, dist: number, radius: number): Uint32Array {
  const kept = new Uint32Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(centers[i * 2] - px, centers[i * 2 + 1] - pz);
    if (Math.max(0, d - radius) <= dist) kept[count++] = i;
  }
  return kept.slice(0, count);
}
