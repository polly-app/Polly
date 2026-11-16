// The two small models a team floor adds: the housing around the wall task board, and the binders
// that stand on the Lead's desk once the work is handed over. Both are optional polish: a model
// that fails to load is logged and left out, and the floor works without it.
//
// Sources and changes are listed in public/models/interior/CREDITS.md.

import { useLoader } from "@react-three/fiber";
import { Component, type ReactNode, Suspense, useEffect, useMemo } from "react";
import { type Material, Mesh, MeshStandardMaterial, type Object3D } from "three";
import { AssetGLTFLoader, optimizedUrl } from "../characters/loaders";
import { floorY } from "../interior/dimensions";
import { MONITOR_BASE_Y } from "../interior/furnitureKit";
import { modelUrl } from "../interior/modelKit";
import { onInteriorEnvMap } from "../interior/surfaces";
import type { FloorLayout } from "../interior/types";
import type { BoardPlace } from "./boardPlace";

/** The housing as modelled: its screen opening, its depth, and where its screen sits (metres). */
export const FRAME_MODEL = { screenW: 0.657, screenH: 0.323, depth: 0.145, screenZ: 0.05, centerY: 0.17 } as const;
/** The housing's depth on the wall, and so how far the board's picture stands off the wall. */
export const FRAME_DEPTH = 0.08;
export const FRAME_SCREEN_Z = FRAME_DEPTH / 2 + (FRAME_MODEL.screenZ * FRAME_DEPTH) / FRAME_MODEL.depth;

class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[teams] a team floor model failed to load", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** A copy of a loaded model with its own materials, lit by the interior's environment map. */
function useModel(file: string): Object3D {
  const gltf = useLoader(AssetGLTFLoader, optimizedUrl(modelUrl(file)));
  const { root, materials } = useMemo(() => {
    const root = gltf.scene.clone(true);
    const materials: MeshStandardMaterial[] = [];
    const copies = new Map<Material, Material>();
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const source = o.material as Material;
      let copy = copies.get(source);
      if (!copy) {
        copy = source.clone();
        copies.set(source, copy);
        if (copy instanceof MeshStandardMaterial) materials.push(copy);
      }
      o.material = copy;
    });
    return { root, materials };
  }, [gltf.scene]);
  useEffect(
    () =>
      onInteriorEnvMap((t) => {
        for (const m of materials) {
          m.envMap = t;
          m.needsUpdate = true;
        }
      }),
    [materials],
  );
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  return root;
}

function Frame({ place }: { place: BoardPlace }) {
  const model = useModel("team_board_frame");
  const sx = place.width / FRAME_MODEL.screenW;
  const sy = place.height / FRAME_MODEL.screenH;
  const sz = FRAME_DEPTH / FRAME_MODEL.depth;
  // The model's origin is at its foot: lift it so its centre is on the board's centre.
  return <primitive object={model} position={[0, place.y - FRAME_MODEL.centerY * sy, FRAME_DEPTH / 2]} scale={[sx, sy, sz]} />;
}

/** The housing around the board, in the board's own frame (the plane faces +z). */
export function BoardFrame({ place }: { place: BoardPlace }) {
  return (
    <Quiet>
      <Suspense fallback={null}>
        <Frame place={place} />
      </Suspense>
    </Quiet>
  );
}

function Folders({ layout }: { layout: FloorLayout }) {
  const model = useModel("handover_folders");
  // The Lead sits at the first desk. The binders stand on the far left corner of its top.
  const desk = useMemo(() => layout.desks.reduce<FloorLayout["desks"][number] | null>((a, b) => (a === null || b.ordinal < a.ordinal ? b : a), null), [layout]);
  if (!desk) return null;
  const fx = Math.sin(desk.facing);
  const fz = Math.cos(desk.facing);
  const side = 0.58;
  const ahead = 0.12;
  // `facing` is the way the seated person looks, so the desk is ahead of the seat's side axis.
  const x = desk.x + fz * side + fx * ahead;
  const z = desk.z - fx * side + fz * ahead;
  return <primitive object={model} position={[x, floorY(layout.level, 0) + MONITOR_BASE_Y, z]} rotation-y={desk.facing + Math.PI / 2} scale={0.62} />;
}

/** The hand-over binders on the Lead's desk: shown once the team has delivered. */
export function HandoverFolders({ layout }: { layout: FloorLayout }) {
  return (
    <Quiet>
      <Suspense fallback={null}>
        <Folders layout={layout} />
      </Suspense>
    </Quiet>
  );
}
