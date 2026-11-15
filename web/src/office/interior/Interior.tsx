// The inside of the HQ, mounted only while the player is in the building. One floor at a time:
// the lobby (level 0) now, office floors as they arrive. Everything is drawn in HQ-local
// coordinates inside one group placed at the tower's base.

import { Component, type ReactNode } from "react";
import { findSpawn } from "../explore/walkable";
import { playerControl } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { HQ } from "./hqFrame";
import { interiorStore, useInterior } from "./interiorStore";
import { LobbyScene } from "./LobbyScene";

/**
 * If anything in the interior throws, leave the building: log it, mark the interior inactive,
 * unlock the camera mode and put the player back on the plaza, so nobody is ever stuck inside.
 */
class InteriorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[interior] failed while mounted; leaving the building", error);
    interiorStore.exit();
    modeStore.lockExplore(false);
    const spawn = findSpawn();
    playerControl.locked = false;
    playerControl.place = { x: spawn.x, z: spawn.z, yaw: spawn.yaw };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function FloorInterior({ level }: { level: number }) {
  // Only the lobby exists so far; office floors are mounted here once they are built.
  return level === 0 ? <LobbyScene /> : null;
}

export function Interior() {
  const { active, level, seed } = useInterior();
  if (!active) return null;
  return (
    <InteriorBoundary>
      <group position={[HQ.x, HQ.baseY, HQ.z]} rotation-y={HQ.ry}>
        <FloorInterior key={`${level}:${seed}`} level={level} />
      </group>
    </InteriorBoundary>
  );
}
