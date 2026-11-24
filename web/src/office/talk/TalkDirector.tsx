// The talk scene's clock, inside the world canvas. It runs before the Explorer's frame (priority
// -1), so a placement made at a cut lands in the same frame as the camera's snap.
//
//  - The probe: who E would talk to (an agent within reach that the user faces, on an HQ office
//    floor or a floor of a department's tower, or the Chief on the top floor), or the desk when
//    the user stands by the executive chair.
//  - The dip: the world fades to black (0.3 s); at its darkest the user is seated (and, through
//    the store, the agent across), the camera cuts to its shot, and the tablet comes up beside
//    the agent's face as the world fades back in.
//  - The user's body while staged: held in the seat (`playerControl.puppet`), then raised the way
//    agents get up (the same curve), then a step out to a walkable point before it is handed back.
//  - The ends: closing the tablet ends the conversation; leaving the floor drops it at once.

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { armMouseLook, releaseMouse } from "../explore/input";
import { playerControl } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { mapUi } from "../map/mapUi";
import { chiefOf, STATE_LABEL } from "../hub/hubState";
import { hubStore } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { CHIEF_SEAT } from "../hub/office/chiefSeat";
import { type Pose, SEAT_TIME, seatBlend } from "../interior/agentBehavior";
import { liveAgents, towerAgents } from "../interior/agentPoses";
import { currentBuilding, isHq } from "../interior/building";
import { floorY } from "../interior/dimensions";
import { frameLot, localToWorld, localYawToWorld } from "../interior/hqFrame";
import { interiorSession } from "../interior/interiorStore";
import { CEO_LEVEL, isSpecialLevel } from "../interior/specialFloors";
import { awayStore } from "./away";
import { callUi } from "./callUi";
import { stage, talkCut } from "./talkCamera";
import { talkFade } from "./talkFade";
import { userLocal } from "./talkActions";
import { talkHint } from "./talkHint";
import { CEO_CHAIR, nearCeoDesk, pickNear, type UserSeat } from "./talkPlaces";
import { talkStore } from "./talkStore";

/** The seat height the sit clip was made for, and how far it leans the body back (InteriorAgents). */
const CLIP_SEAT_Y = 0.47;
const SIT_FORWARD = 0.06;
/** The dip: down, held dark, back up (seconds). */
const DIP_DOWN = 0.32;
const DIP_HOLD = 0.14;
const DIP_UP = 0.55;
/** After the cut, the tablet comes up this much later (the world is fading back in). */
const TABLET_DELAY = 0.28;
/** A called-in agent has sat down: the camera turns to them first, the tablet follows. */
const ARRIVAL_TABLET_DELAY = 0.75;
/** The user's step out of the seat once up, metres a second. */
const STEP_SPEED = 1.05;
/** A conversation at the desk: how long the ending holds before the desk view returns. */
const DESK_OUT = 1.3;

type Body =
  | { mode: "free" }
  | { mode: "seated"; seat: UserSeat; level: number }
  | { mode: "rising"; seat: UserSeat; level: number; t: number; walked: number };

type Dip = { t: number; action: "talk" | "desk"; done: boolean; cancelled: boolean; at: number };

const smoothstep = (u: number) => {
  const k = Math.min(Math.max(u, 0), 1);
  return k * k * (3 - 2 * k);
};

/** The puppet pose (world) of a body in a seat at `u` (1 seated, 0 standing at `stand`). */
function seatPuppet(level: number, seat: UserSeat, u: number, clip: "sit" | "idle") {
  const standPose: Pose = { x: seat.stand[0], z: seat.stand[1], yaw: seat.yaw, y: 0, sit: 0 };
  const seatPose: Pose = { x: seat.x, z: seat.z, yaw: seat.yaw, y: seat.seatY, sit: 1 };
  const p = seatBlend(standPose, seatPose, u);
  const fx = Math.sin(p.yaw) * SIT_FORWARD * p.sit;
  const fz = Math.cos(p.yaw) * SIT_FORWARD * p.sit;
  const [x, z] = localToWorld(p.x + fx, p.z + fz);
  return { x, z, yaw: localYawToWorld(p.yaw), y: floorY(level, frameLot().baseY) + p.y - CLIP_SEAT_Y * p.sit, clip };
}


export function TalkDirector() {
  const body = useRef<Body>({ mode: "free" });
  const dip = useRef<Dip | null>(null);
  const fade = useRef(0);
  const probeIn = useRef(0);
  const tablet = useRef<{ at: number; seq: number; opened: boolean } | null>(null);
  const outClock = useRef<{ seq: number; t: number } | null>(null);
  const locked = useRef(false);
  const clock = useRef(0);
  /** The body is held by this scene (other scenes, the meeting table, hold it too). */
  const held = useRef(false);

  // The tablet beside the person went down (Esc, Tab, a button elsewhere opened the full
  // screen): the conversation ends with it.
  useEffect(
    () =>
      hubUi.subscribe(() => {
        const ui = hubUi.get();
        const s = talkStore.get();
        if (s.phase === "on" && tablet.current?.opened && (!ui.open || ui.layout !== "talk")) talkStore.end();
      }),
    [],
  );
  useEffect(
    () => () => {
      talkStore.reset();
      playerControl.puppet = null;
      stage.desk = false;
      talkHint.set(null);
      if (locked.current) playerControl.locked = false;
    },
    [],
  );

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    clock.current += dt;
    const s = talkStore.get();
    const b = body.current;

    // --- Leaving the floor drops everything ------------------------------------------------------
    const staged = s.phase !== "off" || s.desk || b.mode !== "free" || dip.current !== null;
    const level = s.phase !== "off" ? s.level : b.mode !== "free" ? b.level : s.desk ? CEO_LEVEL : interiorSession.level;
    // A placement from elsewhere (the map's teleport) also ends it: the user is being moved.
    const moved = playerControl.place !== null || playerControl.glide !== null;
    // The desk is on the HQ's top floor; a conversation is in the building it started in.
    const building = s.phase !== "off" ? s.building : null;
    const elsewhere = building !== null ? currentBuilding().id !== building : !isHq();
    if (staged && (moved || !interiorSession.active || elsewhere || interiorSession.ride || interiorSession.level !== level)) {
      talkStore.reset();
      dip.current = null;
      body.current = { mode: "free" };
      if (held.current) playerControl.puppet = null;
      held.current = false;
      stage.desk = false;
      fade.current = 0;
      talkFade.set(0);
      callUi.close();
      if (hubUi.get().layout === "talk" && hubUi.get().open) hubUi.close();
      if (locked.current) {
        playerControl.locked = false;
        locked.current = false;
      }
      return;
    }

    // --- Starting: a dip to black ------------------------------------------------------------------
    if (!dip.current) {
      if (s.phase === "in") dip.current = { t: 0, action: "talk", done: false, cancelled: false, at: 0 };
      else if (s.desk && b.mode === "free" && !stage.desk && s.phase === "off") dip.current = { t: 0, action: "desk", done: false, cancelled: false, at: 0 };
    }
    const d = dip.current;
    if (d) {
      d.t += dt;
      if (!d.done) {
        // Called off before the cut (Esc during the dip): just lift it.
        if (d.action === "talk" ? s.phase !== "in" : !s.desk) {
          d.done = true;
          d.cancelled = true;
        } else if (d.t >= DIP_DOWN) {
          d.done = true;
          d.at = d.t;
          if (d.action === "talk" && s.user) {
            body.current = { mode: "seated", seat: s.user, level: s.level };
            talkCut();
            talkStore.seated();
            tablet.current = { at: clock.current + TABLET_DELAY, seq: talkStore.get().seq, opened: false };
          } else if (d.action === "desk") {
            body.current = { mode: "seated", seat: CEO_CHAIR, level: CEO_LEVEL };
            stage.desk = true;
            talkCut();
            releaseMouse(true);
            // Whoever is called in arrives in the teleport's dust: have its shader ready.
            mapUi.warmUp();
          }
        }
      }
      if (!d.done) fade.current = smoothstep(d.t / DIP_DOWN);
      else if (d.cancelled) fade.current = Math.max(0, fade.current - dt / 0.25);
      else fade.current = 1 - smoothstep((d.t - d.at - DIP_HOLD) / DIP_UP);
      if (d.done && fade.current <= 0) {
        fade.current = 0;
        dip.current = null;
      }
      talkFade.set(fade.current);
    }

    // --- The tablet beside the person --------------------------------------------------------------
    const sNow = talkStore.get();
    if (sNow.phase === "on" && sNow.arrival === "call" && sNow.arrived && !tablet.current) {
      tablet.current = { at: clock.current + ARRIVAL_TABLET_DELAY, seq: sNow.seq, opened: false };
    }
    const tb = tablet.current;
    if (tb && !tb.opened && sNow.phase === "on" && clock.current >= tb.at && sNow.agentId) {
      tb.opened = true;
      hubUi.openTalk(sNow.agentId, sNow.chief);
    }
    if (sNow.phase === "off") tablet.current = null;

    // --- Ending -------------------------------------------------------------------------------------
    if (sNow.phase === "out") {
      if (!outClock.current || outClock.current.seq !== sNow.seq) {
        outClock.current = { seq: sNow.seq, t: 0 };
        const ui = hubUi.get();
        if (ui.open && ui.layout === "talk") hubUi.close();
        tablet.current = null;
        if (sNow.user && body.current.mode === "seated") body.current = { mode: "rising", seat: sNow.user, level: sNow.level, t: 0, walked: 0 };
      }
      outClock.current.t += dt;
      // At the desk the user stays seated: the visitor leaves, then the desk view comes back.
      if (!sNow.user && outClock.current.t >= DESK_OUT) talkStore.done();
    } else outClock.current = null;
    // Up from the desk.
    if (!sNow.desk && stage.desk && body.current.mode === "seated" && sNow.phase === "off") {
      body.current = { mode: "rising", seat: CEO_CHAIR, level: CEO_LEVEL, t: 0, walked: 0 };
      callUi.close();
    }

    // --- The user's body ----------------------------------------------------------------------------
    const nb = body.current;
    if (nb.mode === "seated") {
      playerControl.puppet = seatPuppet(nb.level, nb.seat, 1, "sit");
      held.current = true;
    } else if (nb.mode === "rising") {
      nb.t += dt;
      const u = Math.min(nb.t / SEAT_TIME, 1);
      held.current = true;
      if (u < 1) playerControl.puppet = seatPuppet(nb.level, nb.seat, 1 - u, "idle");
      else {
        // Up: a short step out to a point the body may stand on.
        const [sx, sz] = nb.seat.stand;
        const [ox, oz] = nb.seat.out;
        const len = Math.hypot(ox - sx, oz - sz);
        nb.walked = Math.min(nb.walked + STEP_SPEED * dt, len);
        const k = len > 1e-6 ? nb.walked / len : 1;
        const x = sx + (ox - sx) * k;
        const z = sz + (oz - sz) * k;
        const yaw = len > 0.05 ? Math.atan2(ox - sx, oz - sz) : nb.seat.yaw;
        const [wx, wz] = localToWorld(x, z);
        playerControl.puppet = { x: wx, z: wz, yaw: localYawToWorld(yaw), y: floorY(nb.level, frameLot().baseY), clip: k < 1 ? "walk" : "idle", speed: k < 1 ? STEP_SPEED : 0 };
        if (k >= 1) {
          body.current = { mode: "free" };
          playerControl.puppet = null;
          held.current = false;
          if (nb.seat === CEO_CHAIR && !talkStore.get().desk) stage.desk = false;
          if (talkStore.get().phase === "out") talkStore.done();
          if (modeStore.get() === "explore" && !hubUi.get().open) armMouseLook();
        }
      }
    } else if (held.current && !staged) {
      // Only a hold of this scene's own: the meeting table (office/meeting) holds the body too.
      playerControl.puppet = null;
      held.current = false;
    }

    // Input stays with the scene while anything is staged.
    const hold = talkStore.busy() || body.current.mode !== "free" || dip.current !== null;
    if (hold && !locked.current) {
      playerControl.locked = true;
      locked.current = true;
    } else if (!hold && locked.current) {
      playerControl.locked = false;
      locked.current = false;
    }

    // --- The probe: who E talks to --------------------------------------------------------------------
    probeIn.current -= dt;
    if (probeIn.current > 0) return;
    probeIn.current = 0.15;
    const ui = hubUi.get();
    const lvl = interiorSession.level;
    const hq = isHq();
    const can = !hold && !ui.open && modeStore.get() === "explore" && !modeStore.flying() && interiorSession.active && !interiorSession.ride && !interiorSession.dollhouse && lvl >= 1;
    if (!can || (hq && isSpecialLevel(lvl) && lvl !== CEO_LEVEL)) {
      talkHint.set(null);
      return;
    }
    const me = userLocal();
    const { agents } = hubStore.get().data;
    const byId = new Map(agents.map((a) => [a.id, a]));
    const away = awayStore.get();
    const around: { id: string; x: number; z: number }[] = [];
    if (hq && lvl === CEO_LEVEL) {
      const chief = chiefOf(agents);
      const live = chief ? liveAgents.get(chief.id) : undefined;
      if (chief) around.push({ id: chief.id, x: live?.brain.pose.x ?? CHIEF_SEAT.x, z: live?.brain.pose.z ?? CHIEF_SEAT.z });
    } else {
      // In a department's tower, its residents; in the HQ, the agents of the floor.
      for (const [id, live] of hq ? liveAgents : towerAgents) if (live.level === lvl && byId.has(id) && !away.has(id)) around.push({ id, x: live.brain.pose.x, z: live.brain.pose.z });
    }
    const pick = pickNear(me, around);
    if (pick) {
      const a = byId.get(pick)!;
      talkHint.set({ kind: "agent", agentId: a.id, name: a.name, role: a.role === "chief" ? (a.name === "Chief of Staff" ? "" : "Chief of Staff") : STATE_LABEL[a.state] });
    } else if (hq && lvl === CEO_LEVEL && nearCeoDesk(me.x, me.z)) talkHint.set({ kind: "desk" });
    else talkHint.set(null);
  }, -1);

  return null;
}
