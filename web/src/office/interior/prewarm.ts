// Compiles the interior's shader programs before anyone walks in, so the first step through the
// doors does not stall on shader compilation. A hidden-from-view group with one mesh per interior
// material (plain and instanced, as the floors draw them) is added to the real scene, so the
// programs are built with the scene's actual lights, then removed again.

import { type Camera, Group, InstancedMesh, Mesh, MeshBasicMaterial, type Scene, type WebGLRenderer } from "three";
import { bakedMaterialsFor, uploadLightmaps } from "./bake/lightmaps";
import { floorMaterial, patchMaterial } from "./floorTextures";
import { BASE_FINISHES, PATCH_FINISHES } from "./floorZones";
import { SHELL_MATERIALS, shellMaterial } from "./shellMaterials";
import { kitFor } from "./furnitureKit";
import { glassMaterial, glowMaterial, themedMaterial, UNIT_BOX } from "./sharedGfx";
import { setInteriorTextureRenderer } from "./interiorTextures";
import { RUG_TYPES, rugGeometry, rugMaterial } from "./rugs";
import { SURFACES, surfaceMaterial } from "./surfaces";
import type { Theme } from "./themes";
import { discWarmMaterials } from "../meeting/discMaterials";
import { SCREEN_HOLE } from "../worldScreen/hole";

/**
 * Kept for the session, never disposed: disposing the last material of a program deletes the
 * program, and the next transparent unlit material shown (a tablet's indicator, a camera disc's
 * shade) compiled it again in the middle of a ride.
 */
const SHADE = new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });

export async function prewarmInterior(gl: WebGLRenderer, scene: Scene, camera: Camera, theme: Theme): Promise<void> {
  // Interior textures are uploaded as soon as their KTX2 data arrives, not on first sight.
  setInteriorTextureRenderer(gl);
  const kit = kitFor(theme);
  const group = new Group();
  // Far below the island: compiled, never seen.
  group.position.set(0, -5000, 0);
  const plain = [
    ...BASE_FINISHES.map((f) => floorMaterial(f, theme)),
    ...PATCH_FINISHES.map((f) => patchMaterial(f, theme)),
    ...SHELL_MATERIALS.map((k) => shellMaterial(theme, k)),
    themedMaterial(theme, "core"),
    themedMaterial(theme, "wall"),
    themedMaterial(theme, "ceiling"),
    themedMaterial(theme, "liftTrim"),
    glassMaterial(theme),
    SHADE,
    // Live screens' hole (the CEO office's dashboard, space screens, meeting boards).
    SCREEN_HOLE,
    // The shell's baked variants (lightmapped), and their lightmaps uploaded.
    ...bakedMaterialsFor(theme),
    // The Meeting floor's camera discs (and the camera bubbles' face): kept alive for the session.
    ...discWarmMaterials(),
  ];
  for (const m of plain) group.add(new Mesh(UNIT_BOX, m));
  const instanced = [
    ...SURFACES.map((s) => new InstancedMesh(kit.geometries.desk, surfaceMaterial(theme, s), 1)),
    new InstancedMesh(UNIT_BOX, themedMaterial(theme, "mullion"), 1),
    ...RUG_TYPES.map((t) => new InstancedMesh(rugGeometry(t), rugMaterial(t, theme), 1)),
    new InstancedMesh(UNIT_BOX, glowMaterial(theme, "lamp"), 1),
  ];
  for (const m of instanced) group.add(m);
  scene.add(group);
  try {
    await Promise.all([gl.compileAsync(scene, camera), uploadLightmaps(gl, theme)]);
  } catch {
    // A failed prewarm only means the first entry compiles on demand.
  } finally {
    scene.remove(group);
    for (const m of instanced) m.dispose();
  }
}
