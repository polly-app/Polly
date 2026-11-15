// Per-frame logic of the HQ interior: notices the player walking through the front door, and
// turns the interior on and off. Mounted inside the Canvas next to `Explorer`; it reads the
// player's position from `playerPose` and keeps its own previous position, so the order in which
// the two run within a frame does not matter.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { playerControl, playerPose } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { detailCull } from "../world/detailCull";
import { entranceCrossing } from "./entrance";
import { worldToLocal } from "./hqFrame";
import { interiorStore, useInterior } from "./interiorStore";

export function InteriorRuntime() {
  const gl = useThree((s) => s.gl);
  const { active } = useInterior();
  const prev = useRef<[number, number] | null>(null);

  // What changes when the interior turns on or off. Runs on every `active` change, whoever caused
  // it (the doorway, or the error boundary leaving the building).
  useEffect(() => {
    if (!active) return;
    modeStore.lockExplore(true);
    // Freeze the sun's shadow map: the city does not change while the player is inside.
    gl.shadowMap.autoUpdate = false;
    detailCull.apply(playerPose.x, playerPose.z);
    interiorStore.setCameraTarget("interior");
    return () => {
      modeStore.lockExplore(false);
      gl.shadowMap.autoUpdate = true;
      gl.shadowMap.needsUpdate = true; // one refresh, so the city is lit right on the next frame
      detailCull.restore();
      interiorStore.setCameraTarget("outdoor");
      playerControl.locked = false;
    };
  }, [active, gl]);

  useFrame(() => {
    const cur = worldToLocal(playerPose.x, playerPose.z);
    const last = prev.current;
    prev.current = cur;
    const state = interiorStore.get();

    // Walking through the door only counts in explore mode, once the camera has landed.
    const ready = modeStore.availability() === "ready" && modeStore.get() === "explore" && !modeStore.flying();
    if (last && ready) {
      const crossing = entranceCrossing(last, cur, state.active, state.level);
      if (crossing === "enter") {
        // Lock at once, so a press of C in the same frame cannot start the fly-out.
        modeStore.lockExplore(true);
        interiorStore.enter();
      } else if (crossing === "exit") {
        interiorStore.exit();
      }
    }
    if (state.active) detailCull.update(playerPose.x, playerPose.z);
  });

  return null;
}
