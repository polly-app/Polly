// The Halloween dressing of a floor: which props go where. Pure: no React, Three.js or DOM
// imports, no random source, so equal arguments give equal results.
//
//  - A pumpkin on every desk (beside the monitor, away from the person), on the executive desk
//    and on the reception counter, and a bigger one on the floor beside every tall plant.
//  - A cobweb in every ceiling corner of the curtain wall and on the two front corners of the
//    Core (its back corners stand against the glass), tilted down into the room.
// The default theme has no dressing. Props take no part in walkability or the camera rays.

import { liftFrame } from "./liftFrame";
import { wallLineCorners } from "./panelPosts";
import { clearHeight } from "./shell";
import { plateFor } from "./specialFloors";
import type { Theme } from "./themes";
import type { FloorLayout, FurnitureType } from "./types";

export type DressingProp = {
  kind: "pumpkin" | "cobweb";
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
};

/** Where a pumpkin sits on a piece, in the piece's own frame (it faces +z), and on which height. */
const ON_TOP: Partial<Record<FurnitureType, { dx: number; dz: number; scale: number }>> = {
  // A desk's person sits on its -z side and the monitor stands at +0.18: the pumpkin goes to the side.
  desk: { dx: 0.58, dz: 0.12, scale: 1 },
  // On the L's return, away from the monitor.
  executiveDesk: { dx: -1.12, dz: -0.55, scale: 1.15 },
  // Between the vases and the plant at the ends of the counter.
  receptionDesk: { dx: 0.62, dz: 0.1, scale: 1.3 },
};
/** A floor pumpkin beside each tall plant. */
const BESIDE_PLANT = { dx: 0.55, dz: 0.35, scale: 2.2 };

const COS = [1, 0, -1, 0] as const;
const SIN = [0, 1, 0, -1] as const;

export function selectDressing(layout: FloorLayout, theme: Theme): DressingProp[] {
  if (theme !== "halloween") return [];
  const out: DressingProp[] = [];
  for (const p of layout.furniture) {
    const top = ON_TOP[p.type];
    const spot = top ?? (p.type === "tallPlant" ? BESIDE_PLANT : null);
    if (!spot) continue;
    const c = COS[p.rot];
    const s = SIN[p.rot];
    // The same turn as the instance matrices: x' = c x + s z, z' = -s x + c z.
    const x = p.x + c * spot.dx + s * spot.dz;
    const z = p.z - s * spot.dx + c * spot.dz;
    out.push({ kind: "pumpkin", x, y: top ? p.height : 0, z, yaw: (p.rot * Math.PI) / 2 + 0.4, scale: spot.scale });
  }
  const ceiling = clearHeight(layout.level);
  for (const [x, z] of wallLineCorners(plateFor(layout.level))) {
    out.push({ kind: "cobweb", x, y: ceiling, z, yaw: Math.atan2(-x, -z), scale: 1 });
  }
  const { core } = liftFrame(layout.level);
  for (const [x, z] of [[core.x1, core.z1], [core.x0, core.z1]] as const) {
    out.push({ kind: "cobweb", x, y: ceiling, z, yaw: Math.atan2(x, z - (core.z0 + core.z1) / 2), scale: 0.7 });
  }
  return out;
}
