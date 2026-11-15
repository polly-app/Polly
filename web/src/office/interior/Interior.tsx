// The inside of the HQ, mounted only while the player is in the building. One floor at a time,
// chosen by level: the lobby (0), the office floors (1 to 25), the Amenity floor (26) and the CEO
// office (27). Everything is drawn in HQ-local coordinates inside one group placed at the tower's
// base.
//
// Each floor is `FloorInterior key={floorKey(level, seed, theme)}`: the shell of its plate, the
// furniture kit of its layout, its baked contact shadows, the lift, and what only some floors
// have: the lobby's wordmark, directory and receptionist, the agents of an office floor, the
// CEO office's Wall_Screen. The special floors have no agents.

import { Component, type ReactNode, Suspense, useEffect, useMemo } from "react";
import { findSpawn } from "../explore/walkable";
import { playerControl } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { amenityListed } from "./amenity";
import { useAmenity } from "./amenityStore";
import { floorY } from "./dimensions";
import { FloorShell } from "./FloorShell";
import { floorKey } from "./floorKey";
import { buildInstanceGroups } from "./furnitureKit";
// The extension is explicit: `furnitureKit.ts` and `FurnitureKit.tsx` differ only in case, so on a
// case-insensitive file system a bare "./FurnitureKit" would resolve to the wrong file.
import { FurnitureKit } from "./FurnitureKit.tsx";
import { HQ } from "./hqFrame";
import { interiorStore, useInterior } from "./interiorStore";
import { layoutFor, reportLayoutViolations } from "./layouts";
import { Lift } from "./Lift";
import { Decor } from "./Decor.tsx";
import { Directory } from "./Directory";
import { DressingLayer } from "./DressingLayer";
import { InteriorAgents } from "./InteriorAgents";
import { LobbyDecor } from "./LobbyDecor";
import { FloorShade } from "./FloorShade";
import { AMENITY_LEVEL, CEO_LEVEL, isSpecialLevel, plateFor } from "./specialFloors";
import type { Theme } from "./themes";
import { useTheme } from "./themeStore";
import { WallScreen } from "./WallScreen";

/** Name of the group that holds the interior (the dev panel counts its draw calls). */
export const INTERIOR_ROOT = "hq-interior";

/** A floor that has not said it is ready after this long counts as ready, so a ride never hangs. */
const READY_FALLBACK_MS = 5000;

/**
 * If anything in the interior throws, leave the building: log it, mark the interior inactive,
 * leave the Dollhouse (the mode goes back to explore) and put the player back on the plaza, so
 * nobody is ever stuck inside.
 */
class InteriorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[interior] failed while mounted; leaving the building", error);
    interiorStore.exit();
    if (modeStore.get() === "world") modeStore.set("explore");
    const spawn = findSpawn();
    playerControl.locked = false;
    playerControl.place = { x: spawn.x, z: spawn.z, yaw: spawn.yaw };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Says the floor has mounted: it renders inside the same Suspense boundary as anything that loads. */
function ReadyProbe({ level }: { level: number }) {
  useEffect(() => {
    interiorStore.markReady(level);
  }, [level]);
  return null;
}

function FloorInterior({ level, seed, theme, dollhouse }: { level: number; seed: number; theme: Theme; dollhouse: boolean }) {
  const layout = useMemo(() => layoutFor(level, seed), [level, seed]);
  const groups = useMemo(() => buildInstanceGroups(layout), [layout]);

  // Development: a special layout is checked when its floor mounts.
  useEffect(() => {
    if (import.meta.env.DEV) reportLayoutViolations(layout);
  }, [layout]);

  // A floor that never reports (a failed load) must not hold the lift doors shut.
  useEffect(() => {
    const timer = setTimeout(() => interiorStore.markReady(level), READY_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [level]);

  return (
    <group>
      <FloorShell plate={plateFor(level)} layout={layout} theme={theme} ceilingVisible={!dollhouse} />
      <FurnitureKit groups={groups} theme={theme} floor={floorY(level, 0)} />
      <FloorShade layout={layout} plate={plateFor(level)} theme={theme} />
      <DressingLayer layout={layout} theme={theme} />
      <Decor layout={layout} theme={theme} dollhouse={dollhouse} />
      {level === CEO_LEVEL && <WallScreen layout={layout} theme={theme} />}
      {level === 0 && <Directory layout={layout} theme={theme} />}
      <Lift level={level} theme={theme} />
      <Suspense fallback={null}>
        {level === 0 && <LobbyDecor theme={theme} />}
        {(level === 0 || !isSpecialLevel(level)) && <InteriorAgents layout={layout} onFail={() => interiorStore.markReady(level)} />}
        {/* The interior agents of office floors mount here once they exist (never on levels 26 and 27). */}
        <ReadyProbe level={level} />
      </Suspense>
    </group>
  );
}

export function Interior() {
  const { active, level, seed, dollhouse } = useInterior();
  const theme = useTheme();
  const amenity = useAmenity();
  if (!active) return null;
  // The Amenity floor is mounted only while it is listed: with the setting off it stays while the
  // player is on it, and goes once they have left by a ride.
  if (level === AMENITY_LEVEL && !amenityListed(amenity, level)) return null;
  return (
    <InteriorBoundary>
      <group name={INTERIOR_ROOT} position={[HQ.x, HQ.baseY, HQ.z]} rotation-y={HQ.ry}>
        <FloorInterior key={floorKey(level, seed, theme)} level={level} seed={seed} theme={theme} dollhouse={dollhouse} />
      </group>
    </InteriorBoundary>
  );
}
