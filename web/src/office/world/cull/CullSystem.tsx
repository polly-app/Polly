// Runs culling and LOD selection for every registered model right before each render.
//
// Main camera: frustum planes and position from this frame's camera, the shadow cascade volume
// from ShadowSystem (cascadeState), and while Interior_Active the Detail_Cull gate first (the
// same distance and anchor as world/detailCull.ts). Any other camera (the towers' reflection
// probes) sees every instance at its farthest level instead, since it looks every way.
//
// Also advances the impostor bake queue by one step per frame.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { Frustum, Matrix4, type Camera } from "three";
import { recordSpan } from "../../perf/report";
import { detailCull } from "../detailCull";
import { runImpostorBakes } from "../impostors/impostorBaker";
import { addRenderHook } from "../renderHooks";
import { cascadeState } from "../shadows/cascadeState";
import { type CullFrame, cullModels, updateSpheres } from "./registry";

/** Hook order: the ShadowSystem fits the cascade at 0, culling reads it at 10. */
export const CULL_HOOK_ORDER = 10;

const frustum = new Frustum();
const projScreen = new Matrix4();
const planes = new Float32Array(24);
const frame: CullFrame = { camera: { x: 0, y: 0, z: 0, planes }, cascade: null, detail: null };

/** Timing of the last main-camera pass, in ms (for the perf overlay). */
export const cullTiming = { lastMs: 0 };

function runCull(camera: Camera): void {
  const t0 = performance.now();
  projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projScreen);
  frustum.planes.forEach((p, i) => {
    planes[i * 4] = p.normal.x;
    planes[i * 4 + 1] = p.normal.y;
    planes[i * 4 + 2] = p.normal.z;
    planes[i * 4 + 3] = p.constant;
  });
  const e = camera.matrixWorld.elements;
  frame.camera.x = e[12];
  frame.camera.y = e[13];
  frame.camera.z = e[14];
  frame.cascade = cascadeState.active ? cascadeState.planes : null;
  frame.detail = detailCull.isApplied() ? detailCull.anchor() : null;
  cullModels().forEach((m) => m.update(frame));
  updateSpheres(frame);
  cullTiming.lastMs = performance.now() - t0;
  recordSpan("cull", cullTiming.lastMs);
}

export function CullSystem() {
  const { gl, scene, get } = useThree();
  useEffect(
    () =>
      addRenderHook(scene, CULL_HOOK_ORDER, (_gl, _scene, camera) => {
        if (camera === get().camera) runCull(camera);
        else cullModels().forEach((m) => m.setFullView(true));
      }),
    [scene, get],
  );
  useFrame(() => runImpostorBakes(gl));
  return null;
}
