// The fixed shell of one floor, drawn for the plate of its level: floor and ceiling caps, the
// Core blocks (with the cabin walls), instanced posts on the panel boundaries, sills and the
// merged partition walls of a special floor. Colours come from the palette of the theme, and all
// geometry is cached for the session (see shellGeometry.ts), so mounting a floor allocates only
// the post instance buffer.
//
// Everything is in HQ-local coordinates with y up from the HQ base (the parent group sits there).
// The CEO office has a Big_Window on its back face: no posts inside the span and no sill.

import { useLayoutEffect, useMemo, useRef } from "react";
import { Object3D, type InstancedMesh } from "three";
import { ENTRANCE, ceilingY, floorY } from "./dimensions";
import { liftFrameFor } from "./liftFrame";
import { finishFor, floorMaterial } from "./floorTextures";
import { growRect, insideOctagon, rectContains } from "./geom";
import { panelPosts, wallLineCorners } from "./panelPosts";
import { octagonPlate, partitionGeometry, POST_SIZE, sillGeometry } from "./shellGeometry";
import { glassMaterial, glowMaterial, themedMaterial, UNIT_BOX } from "./sharedGfx";
import { CEO_LEVEL, type Plate } from "./specialFloors";
import type { Theme } from "./themes";
import type { FloorLayout } from "./types";

/** Ceiling light panels: size, and the grid they sit on. */
const PANEL = { w: 1.2, d: 0.6, t: 0.03, step: 3.6 } as const;

/** Centres of the ceiling light panels of a plate: a regular grid, clear of the Core and the glass. */
export function lightPanels(plate: Plate): [number, number][] {
  const out: [number, number][] = [];
  const core = growRect(liftFrameFor(plate).core, 0.9);
  const n = Math.floor(plate.half / PANEL.step);
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const x = i * PANEL.step;
      const z = j * PANEL.step + PANEL.step / 2;
      if (rectContains(core, x, z)) continue;
      if (!insideOctagon(x, z, 1.4, plate)) continue;
      out.push([x, z]);
    }
  }
  return out;
}

/** Name of the ceiling cap, so the Dollhouse can hide it. */
export const CEILING_PLATE_NAME = "ceiling-plate";

type Props = {
  plate: Plate;
  layout: FloorLayout;
  theme: Theme;
  /** False hides the ceiling cap (the Dollhouse). */
  ceilingVisible?: boolean;
};

export function FloorShell({ plate, layout, theme, ceilingVisible = true }: Props) {
  const { level } = layout;
  const floor = floorY(level, 0);
  const height = ceilingY(level, 0) - floor;
  const bigWindow = level === CEO_LEVEL;

  const lobby = level === 0;
  const posts = useMemo(() => {
    // The lobby keeps its doorway clear of posts.
    if (lobby) return panelPosts(plate).filter(([x, z]) => !(z > 0 && Math.abs(x) < ENTRANCE.porchHalf));
    if (!bigWindow) return panelPosts(plate);
    const [, , , , a, b] = wallLineCorners(plate);
    return panelPosts(plate, { skipSpan: { edge: "front", x0: a[0], x1: b[0] } });
  }, [plate, bigWindow, lobby]);
  // The lobby has the granite base course outside instead of sills, and a doorway in front.
  const sills = useMemo(() => (lobby ? null : sillGeometry(plate, bigWindow)), [plate, bigWindow, lobby]);
  const partitions = useMemo(() => partitionGeometry(layout), [layout]);
  const core = useMemo(() => layout.walkable.blockers.filter((b) => b.kind === "core"), [layout]);

  const panels = useMemo(() => lightPanels(plate), [plate]);
  const panelMesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = panelMesh.current;
    if (!mesh) return;
    const dummy = new Object3D();
    panels.forEach(([x, z], i) => {
      dummy.position.set(x, floor + height - PANEL.t / 2, z);
      dummy.scale.set(PANEL.w, PANEL.t, PANEL.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [panels, floor, height]);

  const postMesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = postMesh.current;
    if (!mesh) return;
    const dummy = new Object3D();
    posts.forEach(([x, z], i) => {
      dummy.position.set(x, floor + height / 2, z);
      dummy.scale.set(POST_SIZE, height, POST_SIZE);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [posts, floor, height]);

  return (
    <group>
      <mesh geometry={octagonPlate(plate, "up")} material={floorMaterial(finishFor(level), theme)} position={[0, floor, 0]} receiveShadow />
      <mesh
        name={CEILING_PLATE_NAME}
        geometry={octagonPlate(plate, "down")}
        material={themedMaterial(theme, "ceiling")}
        position={[0, floor + height, 0]}
        visible={ceilingVisible}
        receiveShadow
      />
      {core.map((b, i) => (
        <mesh
          key={`core-${i}`}
          geometry={UNIT_BOX}
          material={themedMaterial(theme, "core")}
          position={[(b.rect.x0 + b.rect.x1) / 2, floor + b.height / 2, (b.rect.z0 + b.rect.z1) / 2]}
          scale={[b.rect.x1 - b.rect.x0, b.height, b.rect.z1 - b.rect.z0]}
          receiveShadow
        />
      ))}
      <instancedMesh
        key={posts.length}
        ref={postMesh}
        args={[UNIT_BOX, themedMaterial(theme, "mullion"), posts.length]}
        frustumCulled={false}
      />
      <instancedMesh
        key={`panels-${panels.length}`}
        ref={panelMesh}
        name={CEILING_PLATE_NAME}
        args={[UNIT_BOX, glowMaterial(theme, "lamp"), panels.length]}
        visible={ceilingVisible}
        frustumCulled={false}
      />
      {sills && <mesh geometry={sills} material={themedMaterial(theme, "sill")} position={[0, floor, 0]} receiveShadow />}
      {partitions.solid && <mesh geometry={partitions.solid} material={themedMaterial(theme, "wall")} position={[0, floor, 0]} receiveShadow />}
      {partitions.frame && <mesh geometry={partitions.frame} material={themedMaterial(theme, "mullion")} position={[0, floor, 0]} />}
      {partitions.glass && <mesh geometry={partitions.glass} material={glassMaterial(theme)} position={[0, floor, 0]} renderOrder={2} />}
    </group>
  );
}
