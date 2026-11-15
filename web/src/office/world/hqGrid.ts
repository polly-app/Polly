// The HQ's facade grid, replayed from the seed exactly as `buildTower` (Buildings.tsx) draws it.
// The interior puts its floor slabs on this grid so they line up with the spandrel bands seen
// from outside. Imports only noise.ts, so Node can load it.

import { mulberry32 } from "./noise";

export const HQ_SEED = 31337;

/** Height of the glazed lobby band (`LOBBY` in Buildings.tsx and glass.ts). */
const LOBBY_HEIGHT = 7;

function replay(seed: number) {
  // buildTower draws floorH first, then the spandrel, for the HQ (its tint, panel width and
  // reflectivity are fixed and draw nothing).
  const r = mulberry32(seed);
  const floorH = 3.7 + r() * 0.5;
  const spandrel = r() < 0.3 ? 0.12 : 0.2 + r() * 0.15;
  return { floorH, spandrel };
}

const { floorH, spandrel } = replay(HQ_SEED);

export const HQ_GRID = {
  lobbyH: LOBBY_HEIGHT,
  /** Floor-to-floor height above the lobby band, in metres. */
  floorH,
  /** Opaque spandrel band as a fraction of `floorH`. */
  spandrel,
  /** Thickness of the slab, in metres (the spandrel band at each floor edge). */
  slab: spandrel * floorH,
} as const;
