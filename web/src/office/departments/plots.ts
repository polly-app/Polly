// Where a department can be: the towers on the island around the HQ. A department moves into a
// tower; the tower itself is not changed, it gets the department's dressing (banners, a sign at its
// entrance, a landmark on its forecourt). Island data, derived from the city's lots. Pure.

import { type Lot, LOTS, lotPoint } from "../world/city";
import type { Department } from "./types";

export type Plot = {
  id: string;
  /** The tower's centre, world metres. */
  x: number;
  z: number;
  /** Which way its front faces (about y). */
  ry: number;
  /** Where the player stands to use it: the middle of its entrance plaza, world metres. */
  door: { x: number; z: number };
  /** What the catalog and the sign call it. */
  name: string;
  lot: Lot;
};

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
/** Island bearing from the HQ: x is east, -z is north (as the map draws it). */
const bearing = (x: number, z: number) => COMPASS[Math.round(((Math.atan2(x, -z) / (Math.PI * 2)) * 8 + 8) % 8) % 8];
const STYLE_WORD: Record<string, string> = { round: "Round tower", setback: "Stepped tower", tiers: "Terraced tower", chamfer: "Faceted tower" };

/** The towers other than the HQ, in the city's own (seeded, stable) order. */
export const PLOTS: readonly Plot[] = LOTS.filter((lot) => lot.style !== "hq").map((lot, i) => {
  const [dx, dz] = lotPoint(lot, 0, lot.d / 2 + lot.front * 0.5);
  return {
    id: `plot-tower-${i + 1}`,
    x: lot.x,
    z: lot.z,
    ry: lot.ry,
    door: { x: dx, z: dz },
    name: `${STYLE_WORD[lot.style] ?? "Tower"}, ${bearing(lot.x, lot.z)} · ${Math.round(lot.height)} m`,
    lot,
  };
});

export const plotById = (id: string): Plot | undefined => PLOTS.find((p) => p.id === id);

/** Towers no department has moved into, in island order. */
export function freePlots(departments: readonly Pick<Department, "plotId">[], plots: readonly Plot[] = PLOTS): Plot[] {
  const taken = new Set(departments.map((d) => d.plotId));
  return plots.filter((p) => !taken.has(p.id));
}

/** The tower whose entrance is within `reach` metres of (x, z), nearest first, or null. */
export function nearestPlot(x: number, z: number, reach: number, plots: readonly Plot[] = PLOTS): Plot | null {
  let best: Plot | null = null;
  let bestD = reach;
  for (const p of plots) {
    const d = Math.hypot(p.door.x - x, p.door.z - z);
    if (d <= bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}
