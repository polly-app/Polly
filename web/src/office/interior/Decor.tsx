// The decorative props of a floor (see decorLayout.ts): each kind instanced from its model, plus the
// pendants' cords as thin instanced cylinders. Hidden in the Dollhouse with the ceiling, so the
// lamps never hang in front of the view from above.
//
// Coordinates are HQ-local with y up from the HQ base; the group lifts everything to the floor.

import { useLoader } from "@react-three/fiber";
import { Component, type ReactNode, Suspense, useMemo } from "react";
import { CylinderGeometry, Matrix4, Quaternion, Vector3 } from "three";
import { selectDecor } from "./decorLayout";
import { floorY } from "./dimensions";
import { Instances, withScreenUV } from "./FurnitureKit.tsx";
import { screenMaterial } from "./screens";
import { AssetGLTFLoader, optimizedUrl } from "../characters/loaders";
import { DECOR_SPECS, type DecorName, modelUrl, prepareModel } from "./modelKit";
import { surfaceMaterial } from "./surfaces";
import type { Theme } from "./themes";
import type { FloorLayout } from "./types";

const CORD = new CylinderGeometry(0.006, 0.006, 1, 6, 1);

function Kind({ name, matrices, theme }: { name: DecorName; matrices: number[][]; theme: Theme }) {
  const spec = DECOR_SPECS[name];
  const gltf = useLoader(AssetGLTFLoader, optimizedUrl(modelUrl(spec.file)));
  const parts = useMemo(() => prepareModel(`decor:${name}`, spec, theme, gltf.scene), [name, spec, theme, gltf.scene]);
  return (
    <>
      {parts.map((p, i) => (
        <Instances
          key={`${i}:${matrices.length}`}
          geometry={p.screen ? withScreenUV(p.geometry, true) : p.geometry}
          material={p.screen ? screenMaterial(1, theme) : p.material}
          matrices={matrices}
        />
      ))}
    </>
  );
}

class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[interior] a decor model failed to load", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Decor({ layout, theme, dollhouse }: { layout: FloorLayout; theme: Theme; dollhouse: boolean }) {
  const { kinds, cords } = useMemo(() => {
    const { props, cords } = selectDecor(layout);
    const kinds = new Map<DecorName, number[][]>();
    const m = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    for (const p of props) {
      if (dollhouse && p.name === "pendant") continue;
      m.compose(new Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), new Vector3(1, 1, 1));
      const list = kinds.get(p.name) ?? [];
      list.push(m.toArray());
      kinds.set(p.name, list);
    }
    const cordMatrices = dollhouse
      ? []
      : cords.map((c) => m.compose(new Vector3(c.x, (c.y0 + c.y1) / 2, c.z), q.identity(), new Vector3(1, Math.max(c.y1 - c.y0, 0.01), 1)).toArray());
    return { kinds, cords: cordMatrices };
  }, [layout, dollhouse]);

  return (
    <group position={[0, floorY(layout.level, 0), 0]}>
      {[...kinds].map(([name, matrices]) => (
        <Quiet key={`${name}:${theme}`}>
          <Suspense fallback={null}>
            <Kind name={name} matrices={matrices} theme={theme} />
          </Suspense>
        </Quiet>
      ))}
      {cords.length > 0 && <Instances geometry={CORD} material={surfaceMaterial(theme, "metal")} matrices={cords} />}
    </group>
  );
}
