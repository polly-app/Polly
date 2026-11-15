// The lobby, drawn as plain palette-coloured blocks: floor, 7 m ceiling, the Core, a partition
// and the reception, sofas and plants. No glass pane is drawn (the curtain wall is front-face
// only, so from inside the city is simply visible). Replaced by FloorShell and FurnitureKit in
// the furniture phase.
//
// Everything is in HQ-local coordinates with y up from the forecourt (the parent group sits at
// the HQ's base height), so the floor plate is at the lobby floor skin of 0.02 m.

import { useMemo } from "react";
import { floorY, LOBBY_H } from "./dimensions";
import { layoutFor } from "./layouts";
import { roleMaterial, OCTAGON_CEILING, OCTAGON_FLOOR, UNIT_BOX, UNIT_CYLINDER, UNIT_SPHERE } from "./sharedGfx";
import type { Blocker, Placement, Rect } from "./types";
import type { SurfaceRole } from "./palette";

/** The floor surface above the forecourt, in the parent group's frame. */
const FLOOR = floorY(0, 0);

/** A block spanning a rectangle from the floor up to `height` above it. */
function Block({ rect, height, role, y0 = 0 }: { rect: Rect; height: number; role: SurfaceRole; y0?: number }) {
  return (
    <mesh
      geometry={UNIT_BOX}
      material={roleMaterial(role)}
      position={[(rect.x0 + rect.x1) / 2, FLOOR + y0 + height / 2, (rect.z0 + rect.z1) / 2]}
      scale={[rect.x1 - rect.x0, height, rect.z1 - rect.z0]}
      receiveShadow
    />
  );
}

function Piece({ p }: { p: Placement }) {
  const { x, z, rot } = p;
  const f = p.footprint;
  if (p.type === "plant") {
    return (
      <group position={[x, FLOOR, z]}>
        <mesh geometry={UNIT_CYLINDER} material={roleMaterial("pot")} position={[0, 0.2, 0]} scale={[0.42, 0.4, 0.42]} receiveShadow />
        <mesh geometry={UNIT_SPHERE} material={roleMaterial("leaf")} position={[0, 0.8, 0]} scale={[0.7, 0.8, 0.7]} receiveShadow />
      </group>
    );
  }
  if (!f) return null;
  if (p.type === "sofa") {
    // A seat and a back, along the footprint's long side; `rot` turns the whole thing.
    return (
      <group position={[x, FLOOR, z]} rotation-y={(rot * Math.PI) / 2}>
        <mesh geometry={UNIT_BOX} material={roleMaterial("sofa")} position={[0, 0.25, 0.1]} scale={[2.0, 0.5, 0.7]} receiveShadow />
        <mesh geometry={UNIT_BOX} material={roleMaterial("sofa")} position={[0, 0.55, -0.35]} scale={[2.0, 0.6, 0.2]} receiveShadow />
      </group>
    );
  }
  return <Block rect={f} height={p.height} role={p.type === "receptionDesk" ? "reception" : "deskTop"} />;
}

export function LobbyScene() {
  const layout = useMemo(() => layoutFor(0, 0), []);
  const core = layout.walkable.blockers.filter((b: Blocker) => b.kind === "core");
  const partition = layout.walkable.blockers.find((b: Blocker) => b.kind === "wall" && b.rect.z1 < 0);
  return (
    <group>
      <mesh geometry={OCTAGON_FLOOR} material={roleMaterial("floor")} position={[0, FLOOR, 0]} receiveShadow />
      <mesh geometry={OCTAGON_CEILING} material={roleMaterial("ceiling")} position={[0, LOBBY_H, 0]} receiveShadow />
      {core.map((b, i) => (
        <Block key={`core-${i}`} rect={b.rect} height={b.height} role="core" />
      ))}
      {partition && <Block rect={{ ...partition.rect, z0: partition.rect.z1 - 0.2 }} height={partition.height} role="wall" />}
      {layout.furniture.map((p, i) => (
        <Piece key={`${p.type}-${i}`} p={p} />
      ))}
    </group>
  );
}
