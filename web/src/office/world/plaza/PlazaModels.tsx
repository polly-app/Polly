// Street furniture drawn from real models (public/models/plaza, converted from the downloaded
// FBX files): the cast-iron and slatted-wood bench (every `bench` on every tower) and the
// octagonal fountain's stone (its water is built in parts.ts). Kits record where each one stands
// (`Kit.model`); this draws them once the models have loaded.
//
// - Benches: one instanced cull model, culled and shadowed per bench by the CullSystem. They
//   collide through plain boxes under each seat (the seat itself is a thin sheet the knee probe
//   could pass under).
// - Fountain: its own mesh, with the towers' solid material in stone (the model came without its
//   texture), so it gets the same speckle and finish as the planters around it. It collides as
//   modelled.

import { useLoader } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { BoxGeometry, BufferAttribute, type BufferGeometry, Mesh, type MeshStandardMaterial, Vector3 } from "three";
import { AssetGLTFLoader, optimizedUrl } from "../../characters/loaders";
import { floatCopy } from "../../interior/modelKit";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { addCollider } from "../colliders";
import { singleUnits } from "../cull/chunks";
import { type CullModelBuild, CullModelView } from "../cull/CullModelView";
import { type LodBands, NEAR_ZONE } from "../cull/lodSelect";
import type { LodPart } from "../cull/registry";
import { SHADOW_STATIC } from "../shadows/layers";
import { markSceneChange } from "../shadows/sceneChange";
import type { ModelInstance } from "../towerKit";
import { COL } from "../towerParts";
import { addFinish, towerSolidMaterial } from "../towerSurface";

const BASE = `${import.meta.env.BASE_URL}models/plaza/`;
/** One level: a bench is under 2k triangles, so the far bands just cull. */
const BANDS: LodBands = { near: NEAR_ZONE, far: 200, band: 2, hysteresis: 1 };

/** The meshes of a loaded model, each with its node transform baked in. */
function partsOf(scene: { updateMatrixWorld: (force?: boolean) => void; traverse: (fn: (o: unknown) => void) => void }): { geometry: BufferGeometry; material: MeshStandardMaterial }[] {
  scene.updateMatrixWorld(true);
  const out: { geometry: BufferGeometry; material: MeshStandardMaterial }[] = [];
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    // Float first: the optimized file stores positions as quantised integers, which would clamp.
    out.push({ geometry: floatCopy(o.geometry as BufferGeometry).applyMatrix4(o.matrixWorld), material: o.material as MeshStandardMaterial });
  });
  return out;
}

function benchBuild(parts: LodPart[], items: ModelInstance[]): CullModelBuild {
  return () => {
    const sphere = mergeGeometries(parts.map((p) => p.geometry.clone().deleteAttribute("uv").deleteAttribute("normal") as BufferGeometry));
    sphere.computeBoundingSphere();
    const bs = sphere.boundingSphere!;
    const matrices = new Float32Array(items.length * 16);
    const c = new Vector3();
    const units = singleUnits(
      items.map((it, i) => {
        it.matrix.toArray(matrices, i * 16);
        c.copy(bs.center).applyMatrix4(it.matrix);
        return { x: c.x, y: c.y, z: c.z, r: bs.radius };
      }),
    );
    return { spec: { name: "bench", levels: [parts, [], []], bands: BANDS, units, matrices, castShadow: true } };
  };
}

/** A box under every seat, in world space, for the collider. */
function seatBoxes(items: ModelInstance[]): Mesh {
  const boxes = items.map((it) => new BoxGeometry(1.72, 0.44, 0.56).translate(0, 0.25, -0.03).applyMatrix4(it.matrix));
  return new Mesh(mergeGeometries(boxes));
}

/** The fountain stone, every placed fountain merged, in the towers' solid material. */
function fountainMesh(parts: { geometry: BufferGeometry }[], items: ModelInstance[]): Mesh {
  const geometries = items.flatMap((it) =>
    parts.map((p) => {
      const g = p.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
      g.applyMatrix4(it.matrix);
      const colors = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) colors.set(COL.stone.toArray(), i);
      g.setAttribute("color", new BufferAttribute(colors, 3));
      return g;
    }),
  );
  const geometry = addFinish(mergeGeometries(geometries));
  const mesh = new Mesh(geometry, towerSolidMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.layers.enable(SHADOW_STATIC);
  return mesh;
}

export function PlazaModels({ models }: { models: ModelInstance[] }) {
  const [benchGltf, fountainGltf] = useLoader(AssetGLTFLoader, [optimizedUrl(BASE + "bench.glb"), optimizedUrl(BASE + "fountain.glb")]);
  const benches = useMemo(() => models.filter((m) => m.kind === "bench"), [models]);
  const fountains = useMemo(() => models.filter((m) => m.kind === "fountain"), [models]);

  const bench = useMemo(() => {
    if (!benches.length) return null;
    const parts: LodPart[] = partsOf(benchGltf.scene).map((p) => ({ geometry: p.geometry, material: p.material }));
    return { build: benchBuild(parts, benches), collider: seatBoxes(benches) };
  }, [benchGltf, benches]);
  const fountain = useMemo(() => (fountains.length ? fountainMesh(partsOf(fountainGltf.scene), fountains) : null), [fountainGltf, fountains]);

  useEffect(() => (bench ? addCollider(bench.collider) : undefined), [bench]);
  useEffect(() => {
    if (!fountain) return;
    markSceneChange();
    return addCollider(fountain);
  }, [fountain]);

  return (
    <group>
      {bench && <CullModelView build={bench.build} />}
      {fountain && <primitive object={fountain} />}
    </group>
  );
}
