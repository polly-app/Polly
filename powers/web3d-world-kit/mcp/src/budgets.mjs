// Budgets. Starting points measured on a real three.js world (Polly, 2026-11). They are not laws:
// re-measure on your own target devices and edit these.

/** Per-model guidance, by kind. Triangles are as drawn (instances counted). */
export const MODEL_BUDGETS = {
  prop: { triangles: 2_000, texture: 1024, fileMB: 2 },
  furniture: { triangles: 5_000, texture: 2048, fileMB: 5 },
  tree: { triangles: 10_000, texture: 2048, fileMB: 5 },
  character: { triangles: 40_000, texture: 2048, fileMB: 15 },
  building: { triangles: 60_000, texture: 2048, fileMB: 20 },
  hero: { triangles: 100_000, texture: 4096, fileMB: 30 },
};

/** Per-frame budgets by target. Calls and triangles count every pass (shadows and probes too). */
export const FRAME_BUDGETS = {
  desktop: { drawCalls: 200, triangles: 2_800_000, frameP95Ms: 16.6, longFrames: 0, newPrograms: 0, textureMB: 1024 },
  laptop: { drawCalls: 150, triangles: 1_500_000, frameP95Ms: 16.6, longFrames: 0, newPrograms: 0, textureMB: 512 },
  "laptop-120hz": { drawCalls: 150, triangles: 1_500_000, frameP95Ms: 8.3, longFrames: 0, newPrograms: 0, textureMB: 512 },
  phone: { drawCalls: 80, triangles: 500_000, frameP95Ms: 16.6, longFrames: 0, newPrograms: 0, textureMB: 256 },
};

export const LONG_FRAME_MS = 50;

/** Each measured value next to its budget, with a verdict. */
export function judge(values, budget) {
  const rows = [];
  for (const [key, limit] of Object.entries(budget)) {
    if (!(key in values)) continue;
    const value = values[key];
    rows.push({ metric: key, value, budget: limit, within: value <= limit });
  }
  return { rows, allWithin: rows.every((r) => r.within) };
}
