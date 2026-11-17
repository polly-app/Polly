// A tower's facade grid and the top of its first tier, replayed from its seed exactly as
// `buildTower` (Buildings.tsx) draws them, so an interior put inside a tower lines its slabs up
// with the spandrel bands seen from outside (as `hqGrid.ts` does for the HQ). Imports only noise.ts
// and types, so Node can load it.

import type { Lot } from "./city";
import { mulberry32 } from "./noise";

/** Height of the glazed lobby band of every tower (`LOBBY` in Buildings.tsx and glass.ts). */
export const TOWER_LOBBY_H = 7;

export type FacadeGrid = {
  lobbyH: number;
  /** Floor-to-floor height above the lobby band, in metres. */
  floorH: number;
  /** Opaque spandrel band as a fraction of `floorH`. */
  spandrel: number;
  /** Thickness of the slab, in metres (the spandrel band at each floor edge). */
  slab: number;
};

export type TowerGrid = FacadeGrid & {
  /** Height above the base where the lowest tier ends (the footprint is the lot's up to here). */
  firstTierTop: number;
};

/**
 * The grid of a tower other than the HQ. `buildTower` draws, in order: the tint, the panel width,
 * the floor height, the spandrel (one or two draws), the reflectivity, the mechanical-floor rhythm
 * (one or two), the fin rhythm (one or two), the fin depth, then the tiers (a setback tower draws
 * its split height). Keep this in step with it (Buildings.tsx warns in development when it drifts).
 */
export function towerGrid(lot: Lot): TowerGrid {
  const r = mulberry32(lot.seed);
  r(); // tint
  r(); // panel width
  const floorH = 3.7 + r() * 0.5;
  const spandrel = r() < 0.3 ? 0.12 : 0.2 + r() * 0.15;
  r(); // reflectivity
  if (r() < 0.6) r(); // mechanical floors
  if (r() < 0.7) r(); // fins
  r(); // fin depth
  const H = lot.height;
  const firstTierTop =
    lot.style === "setback" ? H * (0.45 + r() * 0.2) : lot.style === "tiers" ? H * 0.5 : lot.style === "round" ? H * 0.84 : H;
  return { lobbyH: TOWER_LOBBY_H, floorH, spandrel, slab: spandrel * floorH, firstTierTop };
}
