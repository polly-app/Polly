// Moves the player to an agent or a place at once. In order: close whatever view owns the
// keyboard, wait until the target floor is ready (the flag the lift doors wait on), pick a free
// spot facing the agent, puff, move, puff, close the tablet. Every way it can fail ends in one
// plain sentence and no move.

import { prefersReducedMotion, tabletFocus } from "../agents/tabletFocus";
import { playerControl, playerPose } from "../explore/Explorer";
import { exploreInput } from "../explore/input";
import { modeStore } from "../explore/mode";
import { plazaPlace, surfaceHeight } from "../explore/walkable";
import { hubStore } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { liveAgents } from "../interior/agentPoses";
import { amenityListed } from "../interior/amenity";
import { amenityStore } from "../interior/amenityStore";
import { deskStore } from "../interior/deskStore";
import { floorY, INTERIOR_CAM } from "../interior/dimensions";
import { frameLot, localToWorld, localYawToWorld, worldToLocal } from "../interior/hqFrame";
import { interiorStore } from "../interior/interiorStore";
import { floorNumber, hasLevel, inHq, isHq } from "../interior/building";
import { towerVisit } from "../interior/towerVisit";
import { isWalkableIn, nearestWalkable } from "../interior/interiorWalkable";
import { layoutFor } from "../interior/layouts";
import { liftFrame } from "../interior/liftFrame";
import { rosterStore } from "../interior/roster";
import { AMENITY_LEVEL, CEO_LEVEL, MEETING_LEVEL } from "../interior/specialFloors";
import { teamsStore } from "../teams/teamsStore";
import { peers } from "../multiplayer/session";
import { landNear, type Pose, yawToward } from "./landingSpot";
import { parsePlace, unreachable } from "./mapModel";
import { agentSpot, chiefIdOf, collectAgents } from "./mapSources";
import { mapUi } from "./mapUi";
import { plotById } from "../departments/plots";
import { type TowerSpot, towerFloorName, towerSpotOf } from "../departments/towerFloors";
import { departmentStore } from "../departments/departmentStore";
import { towerBuildingAt } from "../departments/interior/towerBuilding";
import type { Building } from "../interior/building";
import { hqEntranceSpot, scooterSpot, spawnSpot } from "./spots";

export type TeleportTarget = { kind: "agent"; agentId: string } | { kind: "place"; placeId: string };

export type TeleportResult =
  /** The player is there. `level` is the floor (null outdoors); `x`, `z` the spot in world metres. */
  | { status: "arrived"; level: number | null; x: number; z: number }
  /** The target cannot be walked to (offline, no desk, no free spot). The reason was shown. */
  | { status: "unreachable" }
  /** Something else is in the way right now (the lift, a panel, loading). The reason was shown. */
  | { status: "blocked" }
  /** A newer teleport took over. */
  | { status: "cancelled" };

export type TeleportOptions = {
  /** Leave the tablet as it is on arrival (the caller shows something in it). Default: close it. */
  keepTablet?: boolean;
};

/** Timings, milliseconds. The whole effect, from the first puff to the last one fading, is under a second. */
export const TELEPORT = {
  /** From the first puff to the move: the player goes while the dust is thickest. */
  leave: 190,
  /** The longest wait for a floor before giving up. Floors report ready within 5 s at worst. */
  floorTimeout: 9000,
  /** The longest wait for the desk-tablet chat to zoom back out. */
  viewTimeout: 1500,
  /** A free spot this far from the agent is still "next to" it, metres. */
  nearEnough: 4,
  /** Another body within this distance takes the spot, metres. */
  bodyGap: 0.6,
  /** How far the camera turns off the player's back on arrival, radians (about 30 degrees). */
  shoulder: 0.52,
} as const;

let run = 0;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Resolves true once `test()` holds, false after `timeout` ms. Checks whenever the store says it changed. */
function until(subscribe: (l: () => void) => () => void, test: () => boolean, timeout: number): Promise<boolean> {
  if (test()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      off();
      clearTimeout(timer);
      resolve(ok);
    };
    const off = subscribe(() => test() && finish(true));
    const timer = setTimeout(() => finish(false), timeout);
  });
}

/** `cam`: the camera's yaw (same frame as the pose), when it should look past the player's shoulder. */
type Landing = { level: number | null; pose: Pose; cam?: number };

/** The floor's name for the "going there" line. */
function floorName(level: number): string {
  if (level === 0) return "the lobby";
  if (level === CEO_LEVEL) return "the top floor";
  if (level === AMENITY_LEVEL) return "the Game Room";
  if (level === MEETING_LEVEL) return "the Meeting floor";
  return `floor ${inHq(() => floorNumber(level))}`;
}

/** Where a place puts the player, in HQ-local coordinates (or world coordinates outdoors). */
function placeLanding(placeId: string): Landing | string {
  const place = parsePlace(placeId);
  if (!place) return "That place is not on the map any more.";
  if (place.kind === "spot") {
    if (place.spot === "plaza") {
      // The spot the map's Plaza pin marks: out on the main path, facing the HQ.
      const at = plazaPlace();
      return { level: null, pose: { x: at.x, z: at.z, yaw: at.yaw } };
    }
    if (place.spot === "spawn") return { level: null, pose: spawnSpot() };
    const near = scooterSpot();
    return near ? { level: null, pose: near } : "There is no free spot next to your scooter.";
  }
  if (place.kind === "entrance") {
    if (place.building === "hq") return { level: null, pose: hqEntranceSpot() };
    // A tower on the island: the middle of its entrance plaza, facing its doors.
    const plot = plotById(place.building);
    if (!plot) return "That tower is not on the map any more.";
    return { level: null, pose: { x: plot.door.x, z: plot.door.z, yaw: Math.atan2(plot.x - plot.door.x, plot.z - plot.door.z) } };
  }
  if (place.building !== "hq") return "That floor is in a studio's tower.";
  const level = place.level;
  const s = interiorStore.get();
  if (!hasLevel(level)) return "That place is not on the map any more.";
  if (level === AMENITY_LEVEL && !amenityListed(amenityStore.get(), s.active ? s.level : 0)) return "The Game Room floor is switched off.";
  // The lobby: just inside the front doors, looking in. Any other floor: in front of the lift, looking out.
  const lift = liftFrame(level).liftLobby;
  const want: Pose = level === 0 ? { x: 0, z: 14.6, yaw: Math.PI } : { x: 0, z: lift.z1 - 0.6, yaw: 0 };
  const [x, z] = freeSpotNear(want, level, s.seed);
  return { level, pose: { x, z, yaw: want.yaw } };
}

/** Steps tried round a floor's landing spot when someone already stands on it (HQ-local metres, across then back). */
const LANDING_STEPS: readonly [number, number][] = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [-1, -1], [1, -1], [0, -1], [-2, -1], [2, -1], [-3, 0], [3, 0]];
/** Two people landing closer than this would stand in each other. */
const LANDING_GAP = 0.85;

/**
 * The walkable spot nearest `want` on `level` that nobody stands on: people opening the same link
 * (or teleporting to the same floor) land side by side, not inside each other. Steps go across
 * the way the landing faces, then one row back.
 */
function freeSpotNear(want: Pose, level: number, seed: number): [number, number] {
  const y = floorY(level, frameLot().baseY);
  const others: [number, number][] = [];
  for (const p of peers.values()) {
    const last = p.track.samples[p.track.samples.length - 1]?.s;
    if (last && Math.abs(last.p[1] - y) < 1.5) others.push(worldToLocal(last.p[0], last.p[2]));
  }
  const cos = Math.cos(want.yaw);
  const sin = Math.sin(want.yaw);
  let first: [number, number] | null = null;
  for (const [across, back] of LANDING_STEPS) {
    const sx = want.x + across * cos * 0.9 - back * sin * 0.9;
    const sz = want.z - across * sin * 0.9 - back * cos * 0.9;
    const [x, z] = nearestWalkable(sx, sz, level, seed);
    first ??= [x, z];
    if (others.every(([ox, oz]) => Math.hypot(ox - x, oz - z) >= LANDING_GAP)) return [x, z];
  }
  return first!;
}

/**
 * The camera's yaw for a two-shot: turned to one side of the player's back, so the player's body
 * does not hide the agent it faces. The side whose camera spot is clear of walls is taken.
 */
function shoulderYaw(pose: Pose, clear: (x: number, z: number) => boolean): number {
  const at = (yaw: number): [number, number] => [pose.x - Math.sin(yaw) * INTERIOR_CAM.dist, pose.z - Math.cos(yaw) * INTERIOR_CAM.dist];
  const left = pose.yaw + TELEPORT.shoulder;
  const right = pose.yaw - TELEPORT.shoulder;
  return !clear(...at(left)) && clear(...at(right)) ? right : left;
}

/** The free spot next to an agent on a mounted, ready floor. */
function agentLanding(agentId: string): Landing | string {
  const hub = hubStore.get().data;
  const agents = collectAgents(hub, rosterStore.get(), teamsStore.get());
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) return "They are not on staff any more.";
  const seed = interiorStore.get().seed;
  const spot = agentSpot(agent, deskStore.get().assignment, seed, chiefIdOf(hub));
  const reason = unreachable(agent, spot ? { level: spot.level, x: spot.pose.x, z: spot.pose.z } : undefined);
  if (!spot || reason) return reason ?? `${agent.name} has no desk in the office yet, so there is nowhere to go.`;

  const layout = layoutFor(spot.level, seed);
  // Other people on the floor take up room too.
  const others: { x: number; z: number }[] = [];
  for (const [id, live] of liveAgents) if (id !== agentId && live.level === spot.level) others.push(live.brain.pose);
  const crowded = (x: number, z: number) => others.some((o) => Math.hypot(o.x - x, o.z - z) < TELEPORT.bodyGap);
  const world = {
    free: (x: number, z: number) => isWalkableIn(layout, x, z) && !crowded(x, z),
    open: (x: number, z: number) => isWalkableIn(layout, x, z, 0.05),
  };
  const near = landNear(spot.pose, world, { fallback: spot.fallback });
  if (near) return { level: spot.level, pose: near, cam: shoulderYaw(near, (x, z) => isWalkableIn(layout, x, z, 0.2)) };
  // Nothing on the rings: the closest free floor, if it is still next to them.
  const [nx, nz] = nearestWalkable(spot.pose.x, spot.pose.z, spot.level, seed);
  if (Math.hypot(nx - spot.pose.x, nz - spot.pose.z) <= TELEPORT.nearEnough && isWalkableIn(layout, nx, nz)) {
    return { level: spot.level, pose: { x: nx, z: nz, yaw: yawToward(nx, nz, spot.pose.x, spot.pose.z) } };
  }
  return `There is no free spot next to ${agent.name} right now.`;
}

/** The floor an agent is on, before its floor is mounted; or the reason it cannot be reached. */
function agentLevel(agentId: string): number | string {
  const hub = hubStore.get().data;
  const agent = collectAgents(hub, rosterStore.get(), teamsStore.get()).find((a) => a.id === agentId);
  if (!agent) return "They are not on staff any more.";
  const spot = agentSpot(agent, deskStore.get().assignment, interiorStore.get().seed, chiefIdOf(hub));
  return unreachable(agent, spot ? { level: spot.level, x: spot.pose.x, z: spot.pose.z } : undefined) ?? spot!.level;
}

/** Closes whatever view owns the keyboard, or says why the player cannot move now. */
async function clearTheWay(): Promise<string | null> {
  if (modeStore.availability() !== "ready") return "The office is still loading. Try again in a moment.";
  if (interiorStore.get().ride) return "You are in the lift. Try again when the doors open.";
  // The desk-tablet chat has the camera zoomed into a tablet: close it and let it zoom back out.
  if (tabletFocus.get().phase !== "closed") {
    tabletFocus.close();
    const closed = await until(tabletFocus.subscribe, () => tabletFocus.get().phase === "closed", TELEPORT.viewTimeout);
    if (!closed) return "Close the open chat first, then try again.";
    // The layer hands the keyboard back in an effect, a moment after the store says closed.
    for (let i = 0; i < 10 && exploreInput.suspended; i++) await pause(30);
  }
  // The Staff panel (and a benchmark run) hold the player; they cannot be closed from here.
  if (exploreInput.suspended) return "Close the open panel first, then try again.";
  if (modeStore.get() === "world") modeStore.set("explore");
  if (modeStore.get() !== "explore") return "Switch to Explore first, then try again.";
  return null;
}

/** Waits until `level` is mounted and warmed. False on a timeout or when a lift ride takes over. */
async function floorReady(level: number, mine: () => boolean): Promise<boolean> {
  const here = () => {
    const s = interiorStore.get();
    return s.active && s.level === level;
  };
  const ready = () => here() || interiorStore.get().ready[level] === true;
  if (ready()) return true;
  mapUi.setGoing(floorName(level));
  const ask = () => {
    const s = interiorStore.get();
    // Walking through the front door, or a ride ending, clears `pending`: ask again.
    if (mine() && !s.ride && s.pending !== level && !ready()) interiorStore.prepare(level);
  };
  ask();
  const off = interiorStore.subscribe(ask);
  const ok = await until(interiorStore.subscribe, () => !mine() || ready() || interiorStore.get().ride !== null, TELEPORT.floorTimeout);
  off();
  return ok && mine() && ready() && interiorStore.get().ride === null;
}

/** Beside an agent at its workplace in a tower, facing it, the camera past the player's shoulder: as in the HQ. */
function deskLanding(level: number, deskIndex: number, seed: number) {
  const layout = layoutFor(level, seed);
  const desk = layout.desks[deskIndex];
  if (!desk) return null;
  const world = { free: (x: number, z: number) => isWalkableIn(layout, x, z), open: (x: number, z: number) => isWalkableIn(layout, x, z, 0.05) };
  const near = landNear({ x: desk.seat[0], z: desk.seat[1], yaw: desk.facing }, world, { fallback: { x: desk.approach[0], z: desk.approach[1] } });
  if (near) return { ...near, cam: shoulderYaw(near, (x, z) => isWalkableIn(layout, x, z, 0.2)) };
  const [x, z] = desk.approach;
  return { x, z, yaw: yawToward(x, z, desk.seat[0], desk.seat[1]) };
}

/** In front of a tower floor's lift, looking out into the floor. */
function liftLanding(level: number, seed: number) {
  const lift = liftFrame(level).liftLobby;
  const [x, z] = nearestWalkable(0, lift.z1 - 0.6, level, seed);
  return { x, z, yaw: 0 };
}

/**
 * Takes the player into a studio's tower behind its fade: its lobby (just inside the front doors),
 * or straight onto `level` at `at()` (tower-local, read once the tower is the building).
 */
async function goIntoTower(
  building: Building,
  level: number,
  at: (() => { x: number; z: number; yaw: number; cam?: number } | null) | null,
  going: string,
  mine: () => boolean,
  stop: (text: string, status: "unreachable" | "blocked") => TeleportResult,
  options: TeleportOptions,
): Promise<TeleportResult> {
  const blocked = await clearTheWay();
  if (!mine()) return { status: "cancelled" };
  if (blocked) return stop(blocked, "blocked");
  if (towerVisit.get().busy) return stop("Wait for the doors, then try again.", "blocked");
  mapUi.setGoing(going);
  // Out of wherever the player is: another tower, or the HQ's interior.
  if (!isHq()) towerVisit.leaveNow();
  if (interiorStore.get().active) interiorStore.exit();
  const ok = level === 0 || !at ? await towerVisit.enter(building) : await towerVisit.enterAt(building, level, at);
  mapUi.setGoing(null);
  if (!mine()) return { status: "cancelled" };
  if (!ok) return stop(level === 0 ? `Could not get you into the ${building.name} right now. Try again in a moment.` : `Could not get that floor of the ${building.name} ready, so you are at its front doors. Try again in a moment.`, "blocked");
  if (!options.keepTablet) hubUi.close();
  const place = playerControl.place;
  return { status: "arrived", level, x: place?.x ?? playerPose.x, z: place?.z ?? playerPose.z };
}

/** Takes the player to an agent who sits in a studio's tower: onto the agent's floor, next to its workplace and facing it. */
function goToTower(spot: TowerSpot, mine: () => boolean, stop: (text: string, status: "unreachable" | "blocked") => TeleportResult, options: TeleportOptions): Promise<TeleportResult> {
  const seed = interiorStore.get().seed;
  const going = spot.floorName === spot.studio ? `the ${spot.studio}` : `${spot.floorName} in the ${spot.studio}`;
  return goIntoTower(spot.building, spot.level, () => deskLanding(spot.level, spot.desk, seed), going, mine, stop, options);
}

/** Takes the player to a floor of a studio's tower (0: its lobby). */
function goToTowerFloor(plotId: string, level: number, mine: () => boolean, stop: (text: string, status: "unreachable" | "blocked") => TeleportResult, options: TeleportOptions): Promise<TeleportResult> {
  const { data } = departmentStore.get();
  const building = towerBuildingAt(data, plotId);
  if (!building) {
    const moving = Object.values(data.departments).some((d) => d.plotId === plotId);
    return Promise.resolve(stop(moving ? "That studio is still moving in. Try again in a moment." : "Nobody works in that tower, so it is locked.", "unreachable"));
  }
  const seed = interiorStore.get().seed;
  const name = level === 0 ? "Lobby" : (towerFloorName(building.id, level) ?? `Floor ${level}`);
  const going = level === 0 || name === building.name ? `the ${building.name}` : `${name} in the ${building.name}`;
  return goIntoTower(building, level, level === 0 ? null : () => liftLanding(level, seed), going, mine, stop, options);
}

/**
 * Takes the player to an agent (landing next to it, facing it) or to a place. Resolves when the
 * player is there, or with the reason nothing moved. A second call while one waits replaces it.
 */
export async function teleportTo(target: TeleportTarget, options: TeleportOptions = {}): Promise<TeleportResult> {
  const id = ++run;
  const mine = () => id === run;
  const stop = (text: string, status: "unreachable" | "blocked"): TeleportResult => {
    mapUi.setGoing(null);
    mapUi.say(text);
    return { status };
  };

  // 1. Is there anywhere to go? (Before anything closes: a dimmed dot changes nothing.)
  let level: number | null;
  if (target.kind === "agent") {
    // An agent in a studio's tower: its residents, the agents hired into it, team members there.
    const tower = towerSpotOf(target.agentId);
    if (tower) {
      const agent = collectAgents(hubStore.get().data, rosterStore.get(), teamsStore.get()).find((a) => a.id === target.agentId);
      const reason = agent ? unreachable(agent, undefined, true) : null;
      if (reason) return stop(reason, "unreachable");
      return goToTower(tower, mine, stop, options);
    }
    const found = inHq(() => agentLevel(target.agentId));
    if (typeof found === "string") return stop(found, "unreachable");
    level = found;
  } else {
    const place = parsePlace(target.placeId);
    if (place?.kind === "floor" && place.building !== "hq") return goToTowerFloor(place.building, place.level, mine, stop, options);
    const found = inHq(() => placeLanding(target.placeId));
    if (typeof found === "string") return stop(found, "unreachable");
    level = found.level;
  }

  // 2. Close whatever is in the way.
  const blocked = await clearTheWay();
  if (!mine()) return { status: "cancelled" };
  if (blocked) return stop(blocked, "blocked");
  // Every place on the map is in the HQ or outdoors: out of a department's tower first.
  if (!isHq()) {
    if (towerVisit.get().busy) return stop("Wait for the doors, then try again.", "blocked");
    towerVisit.leaveNow();
  }

  // 3. The floor must be there before the player is.
  if (level !== null) {
    const ok = await floorReady(level, mine);
    if (!mine()) return { status: "cancelled" };
    if (!ok) {
      const s = interiorStore.get();
      if (!s.ride && s.pending === level) interiorStore.prepare(null);
      return stop(s.ride ? "You are in the lift. Try again when the doors open." : `Could not get ${floorName(level)} ready. Try again in a moment.`, "blocked");
    }
  }

  // 4. The spot: now that the floor is mounted, the agent's live position is known.
  const landing = target.kind === "agent" ? agentLanding(target.agentId) : placeLanding(target.placeId);
  if (typeof landing === "string") {
    const s = interiorStore.get();
    if (!s.ride && s.pending !== null) interiorStore.prepare(null);
    return stop(landing, "unreachable");
  }
  const indoors = landing.level !== null;
  const [wx, wz] = indoors ? localToWorld(landing.pose.x, landing.pose.z) : [landing.pose.x, landing.pose.z];
  const wyaw = indoors ? localYawToWorld(landing.pose.yaw) : landing.pose.yaw;

  // 5. Puff, move, puff.
  mapUi.setGoing(null);
  const dust = !prefersReducedMotion();
  if (dust) {
    mapUi.burst({ x: playerPose.x, y: playerPose.y, z: playerPose.z }, "leave");
    playerControl.locked = true;
    await pause(TELEPORT.leave);
    playerControl.locked = false;
    if (!mine()) return { status: "cancelled" };
    if (interiorStore.get().ride) return stop("You are in the lift. Try again when the doors open.", "blocked");
  }
  if (landing.level === null) interiorStore.exit();
  else {
    if (!interiorStore.arrive(landing.level)) return stop("You are in the lift. Try again when the doors open.", "blocked");
    // Arriving clears the floor's New badge, as a ride does.
    deskStore.clearBadge(landing.level);
  }
  playerControl.place = { x: wx, z: wz, yaw: wyaw, ...(landing.cam === undefined ? {} : { cam: indoors ? localYawToWorld(landing.cam) : landing.cam }) };
  if (dust) mapUi.burst({ x: wx, y: landing.level === null ? surfaceHeight(wx, wz) : floorY(landing.level, frameLot().baseY), z: wz }, "land");

  // 6. The map closes and the player has control.
  if (!options.keepTablet) hubUi.close();
  return { status: "arrived", level: landing.level, x: wx, z: wz };
}
