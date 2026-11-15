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
import { ceilingY, floorY } from "./dimensions";
import { panelPosts, wallLineCorners } from "./panelPosts";
import { octagonPlate, partitionGeometry, POST_SIZE, sillGeometry } from "./shellGeometry";
import { themedMaterial, UNIT_BOX } from "./sharedGfx";
import { CEO_LEVEL, type Plate } from "./specialFloors";
import type { Theme } from "./themes";
import type { FloorLayout } from "./types";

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

  const posts = useMemo(() => {
    if (!bigWindow) return panelPosts(plate);
    const [a, b] = wallLineCorners(plate);
    return panelPosts(plate, { skipSpan: { edge: "back", x0: a[0], x1: b[0] } });
  }, [plate, bigWindow]);
  const sills = useMemo(() => sillGeometry(plate, bigWindow), [plate, bigWindow]);
  const partitions = useMemo(() => partitionGeometry(layout), [layout]);
  const core = useMemo(() => layout.walkable.blockers.filter((b) => b.kind === "core"), [layout]);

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
      <mesh geometry={octagonPlate(plate, "up")} material={themedMaterial(theme, "floor")} position={[0, floor, 0]} receiveShadow />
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
      {sills && <mesh geometry={sills} material={themedMaterial(theme, "sill")} position={[0, floor, 0]} receiveShadow />}
      {partitions && <mesh geometry={partitions} material={themedMaterial(theme, "wall")} position={[0, floor, 0]} receiveShadow />}
    </group>
  );
}
