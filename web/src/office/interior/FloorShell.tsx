// The fixed shell of one floor, drawn for the plate of its level: the floor cap and its zone
// patches (wood, concrete, terrazzo), the ceiling (acoustic tiles, linear lights, a soffit along
// the glass, wood slat rafts over the social zones), the corner columns, the Core in plaster with
// its cladding (oak slats, a dark door recess, a bronze portal frame, skirting), instanced posts
// on the panel boundaries, sills, the glass partitions and the painted feature walls. Materials come
// from the theme; all geometry is cached for the session (see shellGeometry.ts and
// shellFinish.ts), so mounting a floor allocates only the post instance buffer.
//
// Everything is in HQ-local coordinates with y up from the HQ base (the parent group sits there).
// The CEO office has a Big_Window on its front face: no posts inside the span and no sill.
//
// Baked light: when the floor's type has a valid lightmap (bake/lightmaps.ts), the static parts
// are drawn from the baked shell instead (same geometry with lightmap UVs, materials with the
// lightmap) along with the designed fixtures (bake/fixtures.ts), and the zone patches take the
// floor's lightmap UVs. Without one, the floor is drawn as before.

import { useLayoutEffect, useMemo, useRef } from "react";
import { type BufferGeometry, type Material, Object3D, type InstancedMesh } from "three";
import { type BakedShell, type PartId } from "./bake/bakeScene";
import { bakedMaterial, bakedShellFor, shellPartMaterial } from "./bake/lightmaps";
import { planeUv1 } from "./bake/unwrap";
import { ENTRANCE, ceilingY, floorY } from "./dimensions";
import { floorMaterial, patchMaterial, type FloorFinish } from "./floorTextures";
import { baseFinish } from "./floorZones";
import { LEAF_H } from "./Lift";
import { panelPosts, wallLineCorners } from "./panelPosts";
import { curtainGeometry, octagonPlate, partitionGeometry, POST_SIZE, sillGeometry } from "./shellGeometry";
import { isHq } from "./building";
import { columnGeometry, coreCladding, coreGeometry, featureGeometry, fixtureGeometry, patchGeometry, raftGeometry, soffitGeometry } from "./shellFinish";
import { shellMaterial } from "./shellMaterials";
import { themedMaterial, UNIT_BOX } from "./sharedGfx";
import { CEO_LEVEL, type Plate } from "./specialFloors";
import type { Theme } from "./themes";
import type { FeatureFinish, FloorLayout } from "./types";

/** Name of the ceiling cap, so the Dollhouse can hide it. */
export const CEILING_PLATE_NAME = "ceiling-plate";
/** How far the floor patches sit above the cap (they also win the depth test by an offset). */
const PATCH_LIFT = 0.004;

type Props = {
  plate: Plate;
  layout: FloorLayout;
  theme: Theme;
  /** False hides the ceiling and everything hung from it (the Dollhouse). */
  ceilingVisible?: boolean;
};

/** Parts hung from the ceiling: hidden with it in the Dollhouse. */
const HUNG: ReadonlySet<PartId> = new Set(["ceiling", "soffit", "raftSlats"]);

const patchUv = new WeakMap<BufferGeometry, BufferGeometry>();
/** A zone patch with the floor's lightmap UVs (it lies on the floor, so the floor's mapping fits). */
function bakedPatch(g: BufferGeometry, shell: BakedShell): BufferGeometry {
  let out = patchUv.get(g);
  if (!out) {
    out = planeUv1(g.clone(), shell.floorMap);
    patchUv.set(g, out);
  }
  return out;
}

/** The static shell with baked light. */
function BakedParts({ shell, layout, theme, floor, ceilingVisible }: { shell: BakedShell; layout: FloorLayout; theme: Theme; floor: number; ceilingVisible: boolean }) {
  const { level } = layout;
  const patches = useMemo(() => patchGeometry(layout), [layout]);
  const mat = (m: Material) => bakedMaterial(m, shell.type, theme);
  const parts = shell.parts.map(({ id, geometry }) => (
    <mesh key={id} name={id === "ceiling" ? CEILING_PLATE_NAME : undefined} geometry={geometry} material={mat(shellPartMaterial(id, level, theme))} position={[0, floor, 0]} receiveShadow={id === "floor"} />
  ));
  return (
    <>
      {parts.filter((_, i) => !HUNG.has(shell.parts[i].id))}
      {Object.entries(patches).map(([finish, g]) => (
        <mesh key={finish} geometry={bakedPatch(g, shell)} material={mat(patchMaterial(finish as FloorFinish, theme))} position={[0, floor + PATCH_LIFT, 0]} receiveShadow />
      ))}
      <group visible={ceilingVisible}>
        {parts.filter((_, i) => HUNG.has(shell.parts[i].id))}
        {shell.fixtures.glow && <mesh geometry={shell.fixtures.glow} material={shellMaterial(theme, "glow")} position={[0, floor, 0]} />}
        {shell.fixtures.housing && <mesh geometry={shell.fixtures.housing} material={shellMaterial(theme, "dark")} position={[0, floor, 0]} />}
      </group>
    </>
  );
}

export function FloorShell({ plate, layout, theme, ceilingVisible = true }: Props) {
  const { level } = layout;
  // A department tower's floors are never baked (the bakes are of the HQ's shells): live light, and
  // its own curtain glass (the HQ's facade is its glass).
  const hq = isHq();
  const baked = useMemo(() => (hq ? bakedShellFor(level) : null), [level, hq]);
  const floor = floorY(level, 0);
  const height = ceilingY(level, 0) - floor;
  const bigWindow = level === CEO_LEVEL;

  const lobby = level === 0;
  const posts = useMemo(() => {
    // The lobby keeps its doorway clear of posts.
    if (lobby) return panelPosts(plate).filter(([x, z]) => !(z > 0 && Math.abs(x) < (hq ? ENTRANCE.porchHalf : 1.3)));
    if (!bigWindow) return panelPosts(plate);
    const [, , , , a, b] = wallLineCorners(plate);
    return panelPosts(plate, { skipSpan: { edge: "front", x0: a[0], x1: b[0] } });
  }, [plate, bigWindow, lobby, hq]);
  // The lobby has the granite base course outside instead of sills, and a doorway in front.
  const sills = useMemo(() => (lobby ? null : sillGeometry(plate, bigWindow)), [plate, bigWindow, lobby]);
  const partitions = useMemo(() => partitionGeometry(layout), [layout]);
  const features = useMemo(() => featureGeometry(layout), [layout]);
  const core = useMemo(() => layout.walkable.blockers.filter((b) => b.kind === "core"), [layout]);
  const patches = useMemo(() => patchGeometry(layout), [layout]);
  // A department tower's rafts and lights follow its own plate; the HQ's follow the level.
  const fixtures = useMemo(() => fixtureGeometry(layout, height, hq ? undefined : plate), [layout, height, hq, plate]);
  const rafts = useMemo(() => raftGeometry(layout, height, hq ? undefined : plate), [layout, height, hq, plate]);
  const soffit = useMemo(() => soffitGeometry(plate, height), [plate, height]);
  const columns = useMemo(() => columnGeometry(plate, height), [plate, height]);
  const clad = useMemo(() => coreCladding(plate, height, LEAF_H), [plate, height]);
  const curtain = useMemo(() => (hq ? null : curtainGeometry(plate, height, lobby ? 1.3 : 0)), [hq, plate, height, lobby]);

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

  const plaster = shellMaterial(theme, "plaster");
  // Feature walls and displays: one mesh per finish present (painted plaster, black glass).
  const featureMeshes = Object.entries(features).map(([finish, g]) => (
    <mesh key={finish} geometry={g} material={shellMaterial(theme, finish as FeatureFinish)} position={[0, floor, 0]} receiveShadow />
  ));
  if (baked) {
    return (
      <group>
        <BakedParts shell={baked} layout={layout} theme={theme} floor={floor} ceilingVisible={ceilingVisible} />
        {/* The rafts' glow strips (their light is in the bake). */}
        <group visible={ceilingVisible}>{rafts.glow && <mesh geometry={rafts.glow} material={shellMaterial(theme, "glow")} position={[0, floor, 0]} />}</group>
        <instancedMesh key={posts.length} ref={postMesh} args={[UNIT_BOX, themedMaterial(theme, "mullion"), posts.length]} frustumCulled={false} />
        {partitions.solid && <mesh geometry={partitions.solid} material={plaster} position={[0, floor, 0]} receiveShadow />}
        {partitions.frame && <mesh geometry={partitions.frame} material={themedMaterial(theme, "mullion")} position={[0, floor, 0]} />}
        {partitions.frost && <mesh geometry={partitions.frost} material={shellMaterial(theme, "frost")} position={[0, floor, 0]} renderOrder={2} />}
        {partitions.glass && <mesh geometry={partitions.glass} material={shellMaterial(theme, "glass")} position={[0, floor, 0]} renderOrder={2} />}
        {/* The office floors' feature walls are not in the bake (they move per floor); the fixed floors' are. */}
        {baked.type === "office" && featureMeshes}
      </group>
    );
  }
  return (
    <group>
      {/* Floor: the base finish, and the zone patches over it. */}
      <mesh geometry={octagonPlate(plate, "up")} material={floorMaterial(baseFinish(level), theme)} position={[0, floor, 0]} receiveShadow />
      {Object.entries(patches).map(([finish, g]) => (
        <mesh key={finish} geometry={g} material={patchMaterial(finish as keyof typeof patches, theme)} position={[0, floor + PATCH_LIFT, 0]} receiveShadow />
      ))}

      {/* Ceiling and what hangs from it. */}
      <group visible={ceilingVisible}>
        <mesh name={CEILING_PLATE_NAME} geometry={octagonPlate(plate, "down")} material={shellMaterial(theme, "ceiling")} position={[0, floor + height, 0]} />
        <mesh geometry={soffit} material={shellMaterial(theme, "soffit")} position={[0, floor, 0]} />
        {fixtures && <mesh geometry={fixtures} material={shellMaterial(theme, "glow")} position={[0, floor, 0]} />}
        {rafts.slats && <mesh geometry={rafts.slats} material={shellMaterial(theme, "slats")} position={[0, floor, 0]} />}
        {rafts.glow && <mesh geometry={rafts.glow} material={shellMaterial(theme, "glow")} position={[0, floor, 0]} />}
      </group>

      {/* Structure: corner columns, the Core in plaster and its cladding. */}
      <mesh geometry={columns} material={shellMaterial(theme, "column")} position={[0, floor, 0]} receiveShadow />
      <mesh geometry={coreGeometry(plate, core)} material={plaster} position={[0, floor, 0]} receiveShadow />
      <mesh geometry={clad.slats} material={shellMaterial(theme, "slats")} position={[0, floor, 0]} />
      <mesh geometry={clad.dark} material={shellMaterial(theme, "dark")} position={[0, floor, 0]} />
      <mesh geometry={clad.frame} material={shellMaterial(theme, "bronze")} position={[0, floor, 0]} />

      {/* Curtain wall: posts and sills. */}
      <instancedMesh key={posts.length} ref={postMesh} args={[UNIT_BOX, themedMaterial(theme, "mullion"), posts.length]} frustumCulled={false} />
      {sills && <mesh geometry={sills} material={themedMaterial(theme, "sill")} position={[0, floor, 0]} receiveShadow />}

      {/* Partitions: glass with aluminium frames and frosted bands. */}
      {partitions.solid && <mesh geometry={partitions.solid} material={plaster} position={[0, floor, 0]} receiveShadow />}
      {partitions.frame && <mesh geometry={partitions.frame} material={themedMaterial(theme, "mullion")} position={[0, floor, 0]} />}
      {partitions.frost && <mesh geometry={partitions.frost} material={shellMaterial(theme, "frost")} position={[0, floor, 0]} renderOrder={2} />}
      {partitions.glass && <mesh geometry={partitions.glass} material={shellMaterial(theme, "glass")} position={[0, floor, 0]} renderOrder={2} />}

      {/* Feature walls: the one painted accent wall of a room, and its display. */}
      {featureMeshes}

      {/* A department tower's own curtain glass. */}
      {curtain && <mesh geometry={curtain} material={shellMaterial(theme, "glass")} position={[0, floor, 0]} renderOrder={2} />}
    </group>
  );
}
