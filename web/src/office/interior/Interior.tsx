// The inside of the HQ: the lobby (0), the
// office floors (1 to 25, 29 on), the Amenity floor (26), the CEO office (27) and the Meeting floor
// (28). Everything is drawn in
// HQ-local coordinates inside one group placed at the tower's base.
//
// Each floor is `FloorInterior key={floorKey(level, seed, theme)}`: the shell of its plate, the
// furniture kit of its layout, its baked contact shadows, the lift, and what only some floors
// have: the lobby's wordmark, directory and receptionist, the agents of an office floor, the
// CEO office's Wall_Screen, the Meeting floor's screens and sign. The special floors have no agents.
//
// Outdoors only the lobby is mounted, hidden and warmed, so the walk-in builds nothing. Near the HQ
// (approach.ts) it is shown, revealed a few materials per frame once it is warmed, so it can be
// seen through the ground-floor glass and its first frame on screen is long past by the walk-in.
//
// Floor_Cache: floors stay mounted (hidden) after a ride leaves them, within a texture-memory
// budget (floorCache.ts), so arriving at a visited floor builds nothing. A ride's destination is
// mounted hidden the moment the ride starts and warmed (programs compiled, textures uploaded); it
// reports Destination_Ready only when that is done, and the lift doors wait for it.

import { registerFloor } from "./floorShow";
import { useFrame, useThree } from "@react-three/fiber";
import { Component, type ReactNode, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Group } from "three";
import { installProbeSkip } from "../world/probeSkip";
import { findSpawn } from "../explore/walkable";
import { playerControl } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { amenityListed } from "./amenity";
import { lobbyReveal, useApproach } from "./approach";
import { StaggeredReveal } from "./reveal";
import { useAmenity } from "./amenityStore";
import { floorY } from "./dimensions";
import { FloorShell } from "./FloorShell";
import { cachedFloors, EMPTY_CACHE, floorBytes, levelOfKey, touch, type CacheState } from "./floorCache";
import { floorKey } from "./floorKey";
import { collidersBuiltFor, warmupFloor } from "./floorWarmup";
import { NOT_READY, type ReadyParts } from "./destinationReady";
import { rideReady } from "./rideGate";
import { buildInstanceGroups } from "./furnitureKit";
// The extension is explicit: `furnitureKit.ts` and `FurnitureKit.tsx` differ only in case, so on a
// case-insensitive file system a bare "./FurnitureKit" would resolve to the wrong file.
import { FurnitureKit } from "./FurnitureKit.tsx";
import { frameLot } from "./hqFrame";
import { isHq } from "./building";
import { towerVisit } from "./towerVisit";
import { DeptFloorExtras } from "../departments/interior/DeptFloor";
import { interiorStore, useInterior } from "./interiorStore";
import { layoutFor, reportLayoutViolations } from "./layouts";
import { Lift } from "./Lift";
import { Decor } from "./Decor.tsx";
import { Directory } from "./Directory";
import { DressingLayer } from "./DressingLayer";
import { ChiefOffice } from "../hub/office/ChiefOffice";
import { InteriorAgents } from "./InteriorAgents";
import { LobbyDecor } from "./LobbyDecor";
import { FloorShade } from "./FloorShade";
import { RingPendants } from "./RingPendants";
import { AMENITY_LEVEL, CEO_LEVEL, isSpecialLevel, MEETING_LEVEL, plateFor } from "./specialFloors";
import type { Theme } from "./themes";
import { useTheme } from "./themeStore";
import { WallScreen } from "./WallScreen";
import { Boardroom } from "../voice/Boardroom";
import { TeamFloorExtras } from "../teams/TeamFloorExtras";
import { SpaceScreens } from "../spaces/screens/SpaceScreens";
import { MeetingScreens } from "../meeting/screens/MeetingScreens";
import { MeetingAgent } from "../meeting/MeetingAgent";
import { MeetingSign } from "../meeting/MeetingSign";
import { GameLayer } from "../games/GameLayer";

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
    // In a department's tower: back out onto its doorstep, with the HQ as the building again.
    if (!isHq()) {
      if (modeStore.get() === "world") modeStore.set("explore");
      playerControl.locked = false;
      towerVisit.leaveNow();
      return;
    }
    // Outdoors only the hidden lobby is mounted: nothing to undo, nobody to move.
    if (!interiorStore.get().active) return;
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
function ReadyProbe({ onMounted }: { onMounted(): void }) {
  useEffect(() => onMounted(), [onMounted]);
  return null;
}

type FloorProps = {
  level: number;
  seed: number;
  theme: Theme;
  dollhouse: boolean;
  /** The floor the player is on: drawn at once, with its labels and directory. */
  shown: boolean;
  /** Seen from outside (the lobby, near the HQ): drawn once warmed, revealed over a few frames, no labels. */
  seenFromOutside?: boolean;
};

function FloorInterior({ level, seed, theme, dollhouse, shown, seenFromOutside = false }: FloorProps) {
  // The HQ, or a department's tower (its floors have no HQ furnishings: see deptLayouts.ts). A
  // floor's key carries its building, so this never changes while it is mounted.
  const hq = isHq();
  const layout = useMemo(() => layoutFor(level, seed), [level, seed]);
  const groups = useMemo(() => buildInstanceGroups(layout), [layout]);
  const root = useRef<Group>(null);
  // A lift ride shows this floor the moment it moves the player here (floorShow.ts).
  useEffect(() => (root.current ? registerFloor(root.current, level) : undefined), [level]);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const [parts, setParts] = useState<ReadyParts>(NOT_READY);

  // Development: a special layout is checked when its floor mounts.
  useEffect(() => {
    if (import.meta.env.DEV) reportLayoutViolations(layout);
  }, [layout]);

  // Destination_Ready: mounted (the probe below, after everything in the Suspense boundary has
  // loaded), then warmed (programs compiled, textures uploaded), and the colliders built.
  const onMounted = useMemo(() => () => setParts((p) => (p.mounted ? p : { ...p, mounted: true })), []);
  useEffect(() => {
    if (!parts.mounted || parts.compiled) return;
    let live = true;
    const g = root.current;
    const done = () => {
      if (live) setParts((p) => ({ ...p, compiled: true, texturesUploaded: true, collidersBuilt: collidersBuiltFor(level) }));
    };
    if (!g) done();
    else warmupFloor(gl, scene, camera, g).then(done, (e) => {
      console.error("[interior] floor warm-up failed; opening anyway", e);
      done();
    });
    return () => {
      live = false;
    };
  }, [parts.mounted, parts.compiled, gl, scene, camera, level]);
  useEffect(() => {
    if (rideReady(parts, false)) interiorStore.markReady(level);
  }, [parts, level]);
  // Leaving the cache: the next visit has to report again.
  useEffect(() => () => interiorStore.markUnready(level), [level]);

  // A floor that never reports (a failed load) must not hold the lift doors shut.
  useEffect(() => {
    const timer = setTimeout(() => interiorStore.markReady(level), READY_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [level]);

  // Seen from outside, the floor waits for its warm-up (so its first draw compiles nothing), then
  // is revealed a few materials per frame. The floor the player is on is drawn at once.
  const visible = shown || (seenFromOutside && parts.compiled);
  const reveal = useMemo(() => new StaggeredReveal(), []);
  useLayoutEffect(() => {
    const g = root.current;
    if (!g || !visible) return;
    if (shown) reveal.finish();
    else {
      reveal.start(g);
      // Seen from outside, the floor casts no sun shadow: the sun's maps re-render every frame
      // outdoors, and the lobby's casters doubled its draw calls there. Inside they are frozen
      // (InteriorRuntime), so an interior caster never reaches them anyway.
      g.traverse((o) => void (o.castShadow = false));
    }
    if (level === 0) lobbyReveal.done = !reveal.busy;
  }, [visible, shown, reveal, level]);
  useEffect(
    () => () => {
      reveal.finish();
      if (level === 0) lobbyReveal.done = false;
    },
    [reveal, level],
  );
  useFrame(() => {
    if (!reveal.busy) return;
    const done = reveal.step();
    if (level === 0) lobbyReveal.done = done;
  });
  useEffect(() => {
    if (!visible && level === 0) lobbyReveal.done = false;
  }, [visible, level]);

  return (
    <group ref={root} visible={visible}>
      <FloorShell plate={plateFor(level)} layout={layout} theme={theme} ceilingVisible={!dollhouse} />
      <FurnitureKit groups={groups} theme={theme} floor={floorY(level, 0)} />
      <FloorShade layout={layout} plate={plateFor(level)} theme={theme} />
      <DressingLayer layout={layout} theme={theme} />
      <Decor layout={layout} theme={theme} dollhouse={dollhouse} />
      <RingPendants layout={layout} theme={theme} dollhouse={dollhouse} />
      {hq && level === CEO_LEVEL && <WallScreen layout={layout} theme={theme} />}
      {hq && level === CEO_LEVEL && <Boardroom />}
      {hq && level === MEETING_LEVEL && <MeetingScreens layout={layout} theme={theme} />}
      {hq && level === MEETING_LEVEL && <MeetingSign level={level} theme={theme} />}
      {hq && level === MEETING_LEVEL && <MeetingAgent layout={layout} />}
      {hq && level === AMENITY_LEVEL && <GameLayer floor={floorY(level, 0)} />}
      {hq && level >= 1 && !isSpecialLevel(level) && <TeamFloorExtras layout={layout} theme={theme} />}
      {hq && level === 0 && visible && <Directory layout={layout} theme={theme} />}
      <Lift level={level} theme={theme} shown={shown} dollhouse={dollhouse} />
      {/* The space screens: two by the desk pods of an office floor, one on a studio floor. */}
      <SpaceScreens layout={layout} theme={theme} shown={shown} />
      <Suspense fallback={null}>
        {hq && level === 0 && <LobbyDecor theme={theme} />}
        {hq && (level === 0 || !isSpecialLevel(level)) && <InteriorAgents layout={layout} shown={shown} onFail={() => interiorStore.markReady(level)} />}
        {hq && level === CEO_LEVEL && <ChiefOffice theme={theme} shown={shown} />}
        {!hq && <DeptFloorExtras layout={layout} theme={theme} shown={shown} />}
        <ReadyProbe onMounted={onMounted} />
      </Suspense>
    </group>
  );
}

export function Interior() {
  const { active, level, seed, dollhouse, pending, building } = useInterior();
  const theme = useTheme();
  const amenity = useAmenity();
  const approach = useApproach();
  const cache = useRef<CacheState>(EMPTY_CACHE);
  const keys = useMemo(() => {
    if (!active) {
      // Outdoors the lobby stays mounted, hidden and warmed, so walking in builds and compiles
      // nothing: entering keeps the same key, and React keeps the same floor.
      // A floor being prepared for a teleport (`pending`) is warmed beside it, and the cache starts
      // with both, so arriving straight on that floor keeps the lobby mounted too.
      let outdoors = touch(EMPTY_CACHE, floorKey(0, seed, theme), floorBytes(0));
      if (pending !== null && pending !== 0) outdoors = touch(outdoors, floorKey(pending, seed, theme), floorBytes(pending));
      cache.current = outdoors;
      return outdoors.order;
    }
    cache.current = cachedFloors(cache.current, { level, seed, theme, pending, listed: (l) => l !== AMENITY_LEVEL || amenityListed(amenity, level) });
    return cache.current.order;
    // `building`: the keys carry the current building (floorKey.ts), so a building change remounts.
  }, [active, level, seed, theme, pending, amenity, building]);
  const current = active ? floorKey(level, seed, theme) : null;
  // The interior is drawn in the frame of the building it is in (the HQ unless in a department's tower).
  const lot = frameLot();

  // The towers' reflection probes never draw the interior (world/probeSkip.ts): drawing the lobby
  // into a cube target would compile and first-draw all of its materials there.
  const scene = useThree((s) => s.scene);
  const rootRef = useRef<Group>(null);
  useEffect(() => installProbeSkip(scene, () => [rootRef.current]), [scene]);

  return (
    <InteriorBoundary>
      <group ref={rootRef} name={INTERIOR_ROOT} position={[lot.x, lot.baseY, lot.z]} rotation-y={lot.ry}>
        {keys.map((k) => (
          // One boundary per floor: a floor still loading never blanks the one being shown.
          <Suspense key={k} fallback={null}>
            <FloorInterior
              level={levelOfKey(k)}
              seed={seed}
              theme={theme}
              dollhouse={dollhouse && k === current}
              shown={k === current}
              seenFromOutside={!active && approach && levelOfKey(k) === 0}
            />
          </Suspense>
        ))}
      </group>
    </InteriorBoundary>
  );
}
