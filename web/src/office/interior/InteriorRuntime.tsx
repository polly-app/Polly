// Per-frame logic of the interior: notices the player walking through the front door and turns
// the interior on and off, notices the player standing in the lift cabin (the tablet), and runs
// lift rides. Outdoors it also picks the building whose lobby is loaded: the HQ, or the walk-in
// department tower the camera comes near (one interior is live at a time), and opens that
// building's glass as the camera comes near it (approach.ts). Mounted inside the Canvas next to `Explorer`; it reads the player's position
// from `playerPose` and keeps its own previous position, so the order in which the two run within
// a frame does not matter.
//
// A ride (see ride.ts): the player glides to the stand point and the camera moves to the ride rig;
// the doors close (0 to 0.5 s); the floor is swapped while they are fully closed; the counter
// steps along the ride's path (0.5 to 2.5 s) and the clock holds at 2.5 s until the destination is
// ready; the doors open (2.5 to 3.0 s) and the player is released.

import { isRiding } from "../explore/ride/rideController";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { prepareDing } from "./ding";
import { allLobbyGlasses, approachStep, approachStore, handsOver, lobbyDistance, lobbyGlassOf, lobbyReveal, nearLobby, outdoorBuilding, stepOpen } from "./approach";
import { playerControl, playerPose } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { detailCull } from "../world/detailCull";
import { CUT_OFF, CUT_PLANE, cutConstant } from "./cutPlane";
import { deskStore } from "./deskStore";
import { devRenderer } from "./devRenderer";
import { doorwayOf, entranceCrossing, inDoorway } from "./entrance";
import { rectContains } from "./geom";
import { localToWorld, localYawToWorld, worldToLocal } from "./hqFrame";
import { currentBuilding, HQ_BUILDING, isHq, walkInTowers } from "./building";
import { towerVisit } from "./towerVisit";
import { interiorSession, interiorStore, type RideInfo, useInterior } from "./interiorStore";
import { nearestWalkable, isInteriorWalkable } from "./interiorWalkable";
import { liftFrame } from "./liftFrame";
import { PMREMGenerator } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { preloadModels } from "./FurnitureKit.tsx";
import { prewarmInterior } from "./prewarm";
import { setInteriorEnvMap } from "./surfaces";
import { RIDE, rideAdvance, rideCameraWeight, rideSample } from "./ride";
import { showFloorNow } from "./floorShow";
import { themeStore } from "./themeStore";
import { startStatusTicker } from "./roster";

/** Seconds the player takes to walk to the stand point when a ride starts (before the doors close at 0.5 s). */
const GLIDE_TIME = 0.35;
/** Seconds the camera takes to turn round to the doors when a ride starts (into the travel, doors shut). */
const CAMERA_TURN = 1.1;
/** A step longer than this between two frames is a placement, not a walk through the doors (metres). */
const MAX_DOOR_STEP = 2;
/** The largest frame step a ride clock takes, so a stalled frame cannot skip ticks. */
const MAX_RIDE_STEP = 0.1;

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type RideRun = { ride: RideInfo; t: number; swapped: boolean; reduce: boolean };


/**
 * The stand point in the lift cabin of `level`, facing out through the doors, in world
 * coordinates. Each plate has its own Core position, so the stand point depends on the level.
 */
function standPoint(level: number) {
  const [sx, sz] = liftFrame(level).rideStand;
  const [x, z] = localToWorld(sx, sz);
  return { x, z, yaw: localYawToWorld(0) };
}

export function InteriorRuntime() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const { active, seed } = useInterior();
  const prev = useRef<[number, number] | null>(null);
  const inZone = useRef(false);
  const run = useRef<RideRun | null>(null);
  const lastSeed = useRef(seed);
  const near = useRef(false);

  // The Dollhouse is the world view while inside: mirror it into the interior store.
  useEffect(() => {
    const sync = () => interiorStore.setDollhouse(interiorStore.get().active && modeStore.get() === "world");
    sync();
    const offMode = modeStore.subscribe(sync);
    const offInterior = interiorStore.subscribe(sync);
    return () => {
      offMode();
      offInterior();
      CUT_PLANE.constant = CUT_OFF;
    };
  }, []);

  // Compile the interior's shaders a few seconds after load (once the city is up), so the first
  // walk through the doors does not stall.
  useEffect(() => {
    const timer = setTimeout(() => {
      preloadModels();
      void prewarmInterior(gl, scene, camera, themeStore.get());
    }, 4000);
    return () => clearTimeout(timer);
  }, [gl, scene, camera]);

  // The lift tick's audio context opens the audio device (up to ~100 ms): do it now, at startup,
  // not on the floor pick that starts a ride.
  useEffect(() => prepareDing(), []);

  // Theme_Switch: the new theme's interior materials are built and compiled off-screen before the
  // store commits it, so its first frame has every program (Requirement 17.3 of the performance spec).
  useEffect(() => themeStore.beforeThemeSwitch((theme) => prewarmInterior(gl, scene, camera, theme)), [gl, scene, camera]);

  // A soft studio-like room for interior reflections (wood, metal, stone, the models), generated
  // in code. Only interior materials use it; the city keeps its own probes.
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);
    setInteriorEnvMap(target.texture);
    return () => {
      setInteriorEnvMap(null);
      target.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl]);

  // Desks follow the roster, the seed and the player's floor for as long as the scene is up, and
  // the demo agents now and then start or finish a piece of work.
  useEffect(() => deskStore.connect(), []);
  useEffect(() => startStatusTicker(), []);

  // Development: let the dev panel count GPU resources.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    devRenderer.gl = gl;
    devRenderer.scene = scene;
    devRenderer.camera = camera;
  }, [gl, scene, camera]);

  // What changes when the interior turns on or off. Runs on every `active` change, whoever caused
  // it (the doorway, or the error boundary leaving the building).
  useEffect(() => {
    if (!active) return;
    // Freeze the sun's shadow map: the city does not change while the player is inside.
    gl.shadowMap.autoUpdate = false;
    detailCull.apply(playerPose.x, playerPose.z);
    interiorStore.setCameraTarget("interior");
    inZone.current = false;
    return () => {
      gl.shadowMap.autoUpdate = true;
      gl.shadowMap.needsUpdate = true; // one refresh, so the city is lit right on the next frame
      detailCull.restore();
      interiorStore.setCameraTarget("outdoor");
      playerControl.locked = false;
      run.current = null;
    };
  }, [active, gl]);

  // A new seed rebuilds the floor (the layout key changes). If the player now stands somewhere
  // that is not walkable, move them to the nearest point that is.
  useEffect(() => {
    if (seed === lastSeed.current) return;
    lastSeed.current = seed;
    const s = interiorStore.get();
    if (!s.active || s.ride) return;
    const [lx, lz] = worldToLocal(playerPose.x, playerPose.z);
    if (isInteriorWalkable(lx, lz, s.level, s.seed)) return;
    const [nx, nz] = nearestWalkable(lx, lz, s.level, s.seed);
    const [wx, wz] = localToWorld(nx, nz);
    playerControl.place = { x: wx, z: wz, yaw: localYawToWorld(0) };
  }, [seed]);

  /** Advances the ride in progress by one frame. */
  const stepRide = (ride: RideInfo, dt: number) => {
    let r = run.current;
    if (!r || r.ride !== ride) {
      r = { ride, t: 0, swapped: false, reduce: prefersReducedMotion() };
      run.current = r;
      playerControl.locked = true;
      // The camera turns to face the doors on its own, slower clock (a half turn in 0.35 s whipped
      // the view round); it carries on through the swap below, which keeps the camera as it is.
      playerControl.glide = { ...standPoint(ride.from), duration: GLIDE_TIME, turn: CAMERA_TURN };
      interiorStore.setCameraTarget("ride");
    }
    r.t = rideAdvance(r.t, dt, interiorStore.get().ready[ride.to] === true);
    if (!r.swapped && r.t >= RIDE.close) {
      // The doors are fully closed: swap the floor and stand the player in the new cabin (on
      // another plate it is somewhere else, which nobody can see with the doors shut). The swap
      // runs where the Explorer moves the player, in the same frame, and shows the new floor at
      // once: the floor, the body and the camera all change before that frame is drawn.
      r.swapped = true;
      const to = ride.to;
      playerControl.place = {
        ...standPoint(to),
        keepCam: true,
        before: () => {
          interiorStore.setLevel(to);
          showFloorNow(to);
        },
      };
    }
    // The Explorer never took the placement (not exploring): swap here before the doors open.
    if (r.swapped && r.t >= RIDE.travelEnd && interiorStore.get().level !== ride.to) {
      playerControl.place = null;
      interiorStore.setLevel(ride.to);
      showFloorNow(ride.to);
      playerControl.place = standPoint(ride.to);
    }
    const sample = rideSample(ride.from, ride.path, r.t, r.reduce);
    interiorSession.door = sample.door;
    // Explorer reads `rideBlend` to place the camera between INTERIOR_CAM and RIDE_CAM
    // (smootherstep of the ride time, continuous position and speed) while a ride runs.
    interiorSession.rideBlend = rideCameraWeight(r.t, r.reduce);
    interiorSession.counter = sample.counter;
    interiorSession.ticks = sample.ticks;
    if (r.t >= RIDE.duration) {
      run.current = null;
      playerControl.locked = false;
      interiorStore.setCameraTarget("interior");
      interiorStore.finishRide();
      deskStore.clearBadge(ride.to);
    }
  };

  useFrame((_, rawDt) => {
    const cur = worldToLocal(playerPose.x, playerPose.z);
    const last = prev.current;
    prev.current = cur;
    const state = interiorStore.get();

    // Walking through the door only counts in explore mode, once the camera has landed.
    const ready = modeStore.availability() === "ready" && modeStore.get() === "explore" && !modeStore.flying();
    const building = currentBuilding();
    // Walking through the building's doorway. A jump (a placement: a teleport, the benchmark going
    // to a tower's door) is not a walk through the doors, even when the line between the two
    // points happens to cross the threshold.
    const door = doorwayOf(building);
    if (last && door && ready && Math.hypot(cur[0] - last[0], cur[1] - last[1]) < MAX_DOOR_STEP) {
      const crossing = entranceCrossing(last, cur, state.active, state.level, door);
      // Standing in the doorway outdoors also goes in: the crossing was missed while the interior
      // was still in another building, and the facade would otherwise hold the player in the porch.
      // Not on a scooter: it's parked at the door and walked in.
      if ((crossing === "enter" || inDoorway(cur, state.active, door)) && !isRiding()) {
        interiorStore.enter();
      } else if (crossing === "exit") {
        interiorStore.exit();
      }
    }
    // The approach: near the building the lobby shows through its ground-floor glass (approach.ts).
    const dt = Math.min(rawDt, MAX_RIDE_STEP);
    const glass = lobbyGlassOf(building);
    // Every other building's glass closes (its lobby is not mounted).
    for (const g of allLobbyGlasses()) if (g !== glass && g.value > 0) g.value = stepOpen(g.value, 0, dt);
    if (state.active) {
      // Inside, the lobby glass is open while the lobby is the floor on show.
      glass.value = stepOpen(glass.value, state.level === 0 ? 1 : 0, dt);
    } else {
      const { x, y, z } = camera.position;
      const towers = walkInTowers();
      // Another lobby clearly nearer the camera takes over: this one closes and the interior moves.
      near.current = !handsOver(building, towers, x, y, z) && nearLobby(near.current, lobbyDistance(building, x, y, z));
      const step = approachStep(near.current, approachStore.get(), lobbyReveal.done, glass.value, dt);
      glass.value = step.open;
      approachStore.set(step.show);
      // Once this lobby is shut and hidden, the interior may move to the building now near (or
      // back to the HQ): the old lobby unmounts, the new one mounts hidden and warms. Not while a
      // floor of this building is being got ready (the map's teleport, which may start right at
      // another tower's door).
      const gone = !isHq(building) && !towers.includes(building);
      if (gone || (!near.current && !step.show && step.open === 0 && !towerVisit.get().busy && state.pending === null)) {
        const next = gone ? HQ_BUILDING : outdoorBuilding(towers, x, y, z);
        if (next !== building && interiorStore.setBuilding(next)) {
          near.current = false;
          prev.current = null;
          if (gone) approachStore.set(false);
        }
      }
    }
    // The Dollhouse cut: the tower above the current floor's ceiling is clipped away.
    CUT_PLANE.constant = cutConstant(state.active && state.dollhouse && isHq(), state.level, building.lot.baseY);
    if (!state.active) return;
    detailCull.update(playerPose.x, playerPose.z);

    if (state.ride) {
      stepRide(state.ride, Math.min(rawDt, MAX_RIDE_STEP));
    } else {
      run.current = null;
      // The tablet follows the lift cabin zone.
      const inside = rectContains(liftFrame(state.level).cabinZone, cur[0], cur[1]);
      if (inside !== inZone.current) {
        inZone.current = inside;
        interiorStore.tabletEvent(inside ? "enterZone" : "leaveZone");
      }
    }
  });

  return null;
}
