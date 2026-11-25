// The outdoor sun and its two shadow maps (Requirements 11 and 12).
//
// - Shadow_Cascade: a 2048² map, 80 m square (3.9 cm texels), fitted around the camera and the
//   player (cascadeFit.ts) and moved in whole texels. Its camera renders layer 0 (characters,
//   buildings, props: anything with `castShadow`) plus SHADOW_DYNAMIC (the Vegetation casters
//   CullSystem picks for the cascade volume). It re-renders only when the snapped fit moved or a
//   Dynamic_Caster moved (cascadeState.ts). With the camera far from the focus (the world-view
//   orbit), the cascade is parked: one empty render far away, then none.
// - Static_Shadow_Map: a 4096² map over the same ±330 m the old single shadow covered, rendering
//   SHADOW_STATIC only (buildings and every Vegetation instance at LOD1). It renders once at start
//   and then only on a Scene_Change (sceneChange.ts), never while Interior_Active is true.
// shadowChunks.ts blends the two in every lit material.
//
// Fallback (Requirement 11.8): if one cascade could not reach 8 cm texels within the frame
// budget, three.js's `CSM` addon (examples/jsm/csm) would replace the cascade light with three
// view-split cascades; the static light and its scheduler stay as they are. Not needed so far
// (see the design document's implementation decisions).

import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { DirectionalLight, Group, type OrthographicCamera, type Texture, Vector3 } from "three";
import { playerPose } from "../../explore/Explorer";
import { modeStore } from "../../explore/mode";
import { interiorSession } from "../../interior/interiorStore";
import { themeStore } from "../../interior/themeStore";
import { registerTexture, unregisterTexture } from "../../perf/renderStats";
import { SUN_DIRECTION } from "../atmosphere";
import { addRenderHook } from "../renderHooks";
import { CASCADE, type CascadeFit, cascadeNeedsRender, cascadePlanes, fitCascade, fromLightSpace, lightBasis, STATIC_SHADOW } from "./cascadeFit";
import { cascadeState, consumeDynamicMoved } from "./cascadeState";
import { SHADOW_DYNAMIC, SHADOW_STATIC } from "./layers";
import { consumeSceneChange, initialStaticState, markSceneChange, stepStatic } from "./sceneChange";
import "./shadowChunks";
import { SUN_LIGHT } from "./sun";

/**
 * Where the cascade centres instead of the player, while set: the title screen's film points it at
 * the helipad while the helicopter lands there, far from where the player stands.
 */
export const shadowFocus: { at: Vector3 | null } = { at: null };

/** Beyond this camera-to-focus distance the cascade parks and the static map shades everything. */
const PARK_DISTANCE = 140;
/** Hook order: before culling (10), which reads the cascade volume. */
export const SHADOW_HOOK_ORDER = 0;

function makeSun(intensity: number, size: number, extent: number, near: number, far: number): DirectionalLight {
  const light = new DirectionalLight(SUN_LIGHT.color, intensity);
  light.castShadow = true;
  light.shadow.mapSize.set(size, size);
  const cam = light.shadow.camera as OrthographicCamera;
  cam.left = -extent;
  cam.right = extent;
  cam.top = extent;
  cam.bottom = -extent;
  cam.near = near;
  cam.far = far;
  cam.updateProjectionMatrix();
  light.shadow.autoUpdate = false;
  light.shadow.needsUpdate = true;
  return light;
}

export function ShadowSystem() {
  const { scene, get } = useThree();
  const rig = useMemo(() => {
    const group = new Group();
    group.name = "ShadowSystem";
    // Order matters: the cascade light must be directional shadow slot 0 (see shadowChunks.ts).
    const cascade = makeSun(SUN_LIGHT.intensity, CASCADE.mapSize, CASCADE.halfExtent, CASCADE.near, CASCADE.far);
    cascade.shadow.bias = -0.0002;
    cascade.shadow.normalBias = 0.04;
    cascade.shadow.radius = 1.5;
    cascade.shadow.camera.layers.enable(SHADOW_DYNAMIC);
    const stat = makeSun(0, STATIC_SHADOW.mapSize, STATIC_SHADOW.halfExtent, STATIC_SHADOW.near, STATIC_SHADOW.far);
    stat.shadow.bias = -0.0003;
    stat.shadow.normalBias = 0.15;
    stat.shadow.camera.layers.set(SHADOW_STATIC);
    stat.position.copy(SUN_DIRECTION).multiplyScalar(STATIC_SHADOW.lightDistance);
    group.add(cascade, cascade.target, stat, stat.target);
    return { group, cascade, stat };
  }, []);

  useEffect(() => {
    const basis = lightBasis(SUN_DIRECTION);
    cascadeState.basis = basis;
    let prevFit: CascadeFit | null = null;
    let parked = false;
    let staticState = initialStaticState();
    const focus = new Vector3();
    const camPos = new Vector3();
    const centre = new Vector3();
    // The sun direction is fixed today; mounting is the one sun change.
    markSceneChange();
    const offTheme = themeStore.subscribe(markSceneChange);

    // The shadow maps exist after their first render; report them to the perf texture estimate.
    const registered = new Set<Texture>();
    const report = () => {
      for (const l of [rig.cascade, rig.stat]) {
        const t = l.shadow.map?.texture;
        if (t && !registered.has(t)) {
          registered.add(t);
          registerTexture(t);
        }
      }
    };

    const off = addRenderHook(scene, SHADOW_HOOK_ORDER, (_gl, _scene, camera) => {
      const state = get();
      if (camera !== state.camera) return;
      if (registered.size < 2) report();
      // Static map: once at start and on Scene_Change, never inside the HQ.
      const step = stepStatic(staticState, { changed: consumeSceneChange(), interior: interiorSession.active });
      staticState = step.state;
      if (step.render) rig.stat.shadow.needsUpdate = true;

      if (interiorSession.active) return; // the sun's maps are frozen inside (InteriorRuntime)
      camera.getWorldPosition(camPos);
      const controls = state.controls as unknown as { target?: Vector3 } | null;
      if (shadowFocus.at) focus.copy(shadowFocus.at);
      else if (modeStore.get() === "explore") focus.set(playerPose.x, playerPose.y, playerPose.z);
      else if (controls?.target) focus.copy(controls.target);
      else focus.copy(camPos);
      const moved = consumeDynamicMoved();

      if (camPos.distanceTo(focus) > PARK_DISTANCE) {
        cascadeState.active = false;
        if (!parked) {
          parked = true;
          prevFit = null;
          // One render with the cascade far below the island: every receiver then reads w = 0.
          rig.cascade.position.set(0, -1e5 + CASCADE.lightDistance, 0);
          rig.cascade.target.position.set(0, -1e5, 0);
          rig.cascade.updateMatrixWorld();
          rig.cascade.target.updateMatrixWorld();
          rig.cascade.shadow.needsUpdate = true;
        }
        return;
      }
      parked = false;
      const fit = fitCascade(camPos, focus, SUN_DIRECTION, CASCADE);
      cascadeState.fit = fit;
      cascadeState.active = true;
      cascadePlanes(fit, basis, CASCADE, cascadeState.planes);
      if (!cascadeNeedsRender(prevFit, fit, moved)) return;
      prevFit = fit;
      const c = fromLightSpace(fit.centerLs, basis);
      centre.set(c.x, c.y, c.z);
      rig.cascade.target.position.copy(centre);
      rig.cascade.position.copy(centre).addScaledVector(SUN_DIRECTION, CASCADE.lightDistance);
      rig.cascade.updateMatrixWorld();
      rig.cascade.target.updateMatrixWorld();
      rig.cascade.shadow.needsUpdate = true;
    });
    return () => {
      off();
      offTheme();
      registered.forEach(unregisterTexture);
      cascadeState.active = false;
    };
  }, [scene, get, rig]);

  return <primitive object={rig.group} />;
}
