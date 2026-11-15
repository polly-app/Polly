// The furniture of one floor: one instanced mesh per furniture type, drawn with the kit of the
// current theme. The geometries and the material are shared for the session; the only per-mount
// resource is each mesh's instance buffer, which is freed on unmount.
//
// `groups` come from `buildInstanceGroups(layout)`; `floor` is the floor surface height in the
// parent group's frame (HQ-local, y up from the HQ base).

import { useLayoutEffect, useRef } from "react";
import { Matrix4, type InstancedMesh } from "three";
import { type InstanceGroup, kitFor } from "./furnitureKit";
import type { Theme } from "./themes";

type Props = { groups: readonly InstanceGroup[]; theme: Theme; floor?: number };

function TypeMesh({ group, theme }: { group: InstanceGroup; theme: Theme }) {
  const ref = useRef<InstancedMesh>(null);
  const kit = kitFor(theme);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new Matrix4();
    group.matrices.forEach((elements, i) => mesh.setMatrixAt(i, m.fromArray(elements)));
    mesh.instanceMatrix.needsUpdate = true;
    return () => mesh.dispose(); // the instance buffer only; geometry and material are shared
  }, [group]);

  return <instancedMesh ref={ref} args={[kit.geometries[group.type], kit.material, group.matrices.length]} castShadow receiveShadow frustumCulled={false} />;
}

export function FurnitureKit({ groups, theme, floor = 0 }: Props) {
  return (
    <group position={[0, floor, 0]}>
      {groups.map((g) => (
        <TypeMesh key={`${g.type}:${theme}:${g.matrices.length}`} group={g} theme={theme} />
      ))}
    </group>
  );
}
