// The meeting's clock inside the world canvas (priority -1, before the Explorer, like the talk
// director). It runs only while something meeting-related happens on the Meeting floor:
//
//  - Walk: after Join, the body walks (no input) into the hall, then, once the room has given a
//    seat, round the table to behind that chair, along a path from the floor's nav grid.
//  - Sit, seated, rise: the body is held in the chair (`playerControl.puppet`), lowered into it the
//    way agents sit, and raised and stepped out behind it on Esc or E (seatKeys.ts).
//  - The gate: for someone not invited while a meeting runs, the hall's doorways block (hallGate.ts)
//    and standing at one shows "Meeting in progress" with Ask to join. Checked at 5 Hz.
//
// Leaving the floor, a teleport or the meeting ending drops everything at once.

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { armMouseLook, releaseMouse } from "../explore/input";
import { playerControl, playerPose } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { hubUi } from "../hub/hubUi";
import { type Pose, SEAT_TIME, seatBlend } from "../interior/agentBehavior";
import { floorY } from "../interior/dimensions";
import { frameLot, localToWorld, localYawToWorld, worldToLocal } from "../interior/hqFrame";
import { interiorSession } from "../interior/interiorStore";
import { layoutFor } from "../interior/layouts";
import type { Point } from "../interior/nav";
import { MEETING_LEVEL } from "../interior/specialFloors";
import { MEETING_SEAT_COUNT } from "../../shared/net";
import { presence } from "../multiplayer/session";
import type { UserSeat } from "../talk/talkPlaces";
import { DiscStress } from "./DiscStress";
import { setHallGate } from "./hallGate";
import { onMeetingFloorNow } from "./joinMeeting";
import { roleOf, seatOf } from "./meetingRules";
import { meetingStore } from "./meetingStore";
import { doorwayDistance, HALL_ENTRY, inHall, personPath, userSeatFor } from "./seatPlaces";

/** The sit clip was made for this seat height, and leans the body back this much (as in the talk director). */
const CLIP_SEAT_Y = 0.47;
const SIT_FORWARD = 0.06;
/** The walk to the table, metres a second. */
const WALK_PACE = 1.9;
/** The step out from behind the chair once up. */
const STEP_SPEED = 1.05;
/** In the hall with no seat yet: how long to wait for the room before standing. */
const SEAT_WAIT = 4;
/** …and how long while seats are free and I am invited (the room may hear my place late). */
const SEAT_WAIT_FREE = 30;
/** "Meeting in progress" shows this close to a doorway (metres). */
const GATE_NEAR = 2.4;


type Leg = { kind: "entry" | "seat"; seat: number | null };
type Body = { mode: "free" } | { mode: "sit" | "seated"; seat: number; t: number } | { mode: "rise"; seat: number; t: number; walked: number };

/** The puppet pose (world) of a body in `seat` at `u` (1 seated, 0 standing behind the chair). */
function seatPuppet(seat: UserSeat, u: number, clip: "sit" | "idle") {
  const standPose: Pose = { x: seat.stand[0], z: seat.stand[1], yaw: seat.yaw, y: 0, sit: 0 };
  const seatPose: Pose = { x: seat.x, z: seat.z, yaw: seat.yaw, y: seat.seatY, sit: 1 };
  const p = seatBlend(standPose, seatPose, u);
  const fx = Math.sin(p.yaw) * SIT_FORWARD * p.sit;
  const fz = Math.cos(p.yaw) * SIT_FORWARD * p.sit;
  const [x, z] = localToWorld(p.x + fx, p.z + fz);
  return { x, z, yaw: localYawToWorld(p.yaw), y: floorY(MEETING_LEVEL, frameLot().baseY) + p.y - CLIP_SEAT_Y * p.sit, clip };
}

const meLocal = (): Point => worldToLocal(playerPose.x, playerPose.z);

const walkPath = (from: Point, to: Point, then: readonly Point[] = []): Point[] | null => personPath(layoutFor(MEETING_LEVEL, interiorSession.seed), from, to, then);

/** Starts a walk along an HQ-local path (its first point is where the body stands). */
function walkLocal(path: readonly Point[]) {
  if (path.length < 2) return;
  playerControl.walk = {
    points: path.slice(1).map(([x, z]) => {
      const [wx, wz] = localToWorld(x, z);
      return { x: wx, z: wz };
    }),
    speed: WALK_PACE,
  };
}

export function MeetingDirector() {
  const body = useRef<Body>({ mode: "free" });
  const leg = useRef<Leg | null>(null);
  const waited = useRef(0);
  const locked = useRef(false);
  const gateIn = useRef(0);

  const lock = (on: boolean) => {
    if (on === locked.current) return;
    locked.current = on;
    playerControl.locked = on;
  };

  const drop = () => {
    const wasBody = body.current.mode !== "free";
    body.current = { mode: "free" };
    if (leg.current) playerControl.walk = null;
    leg.current = null;
    if (wasBody) playerControl.puppet = null;
    lock(false);
    const s = meetingStore.get();
    // A join that never reached the chair brings the invite card back, so Join can be pressed again.
    const unseated = s.joining && !wasBody;
    if (s.phase !== "off" || s.joining || s.seat !== null) meetingStore.set({ phase: "off", joining: false, seat: null, look: 0, ...(unseated ? { hiddenFor: null } : {}) });
  };

  useEffect(() => () => {
    setHallGate(false);
    if (body.current.mode !== "free") playerControl.puppet = null;
    if (locked.current) playerControl.locked = false;
  }, []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const s = meetingStore.get();
    const me = presence.get().selfId;
    const here = onMeetingFloorNow();

    // --- The gate, 5 times a second -------------------------------------------------------------
    gateIn.current -= dt;
    if (gateIn.current <= 0) {
      gateIn.current = 0.2;
      const [x, z] = meLocal();
      const outsider = here && !!s.view && roleOf(s.view, me) === "none";
      // Only from outside: someone already in the hall when the meeting started can walk out.
      const gated = outsider && !inHall(x, z);
      setHallGate(gated);
      const atGate = gated && doorwayDistance(x, z) < GATE_NEAR;
      if (atGate !== s.atGate) meetingStore.set({ atGate });
    }

    const b = body.current;
    const busy = s.phase !== "off" || b.mode !== "free";
    if (!busy) return;
    // Moved elsewhere (a teleport, the lift, out of the building): everything drops at once.
    const moved = playerControl.place !== null || playerControl.glide !== null;
    if (!here || (moved && (leg.current !== null || b.mode !== "free"))) {
      drop();
      return;
    }
    // A placement still landing before any leg started (the join's arrival): try next frame.
    if (moved) return;
    // The meeting ended: a walk stops; a seated body stands up where it is.
    if (!s.view) {
      if (b.mode === "seated" || b.mode === "sit") {
        if (s.phase !== "rise") meetingStore.set({ phase: "rise", look: 0 });
      } else if (b.mode === "free") {
        drop();
        return;
      }
    }

    // --- Walking to the table ------------------------------------------------------------------------
    if (s.phase === "walk" && s.view) {
      const mySeat = seatOf(s.view, me);
      const [x, z] = meLocal();
      const l = leg.current;
      // A leg ended (the walk was used up), or none started yet.
      // A seat came while heading into the hall: straight on to it, no stop at the entry point.
      if (!l || (l.kind === "seat" && l.seat !== mySeat) || (l.kind === "entry" && mySeat !== null) || playerControl.walk === null) {
        if (l?.kind === "seat" && l.seat === mySeat && playerControl.walk === null && mySeat !== null) {
          // Behind the chair: sit down.
          leg.current = null;
          body.current = { mode: "sit", seat: mySeat, t: 0 };
          meetingStore.set({ phase: "sit", seat: mySeat, joining: false });
          return;
        }
        if (mySeat !== null) {
          const seat = userSeatFor(mySeat);
          leg.current = { kind: "seat", seat: mySeat };
          walkLocal(walkPath([x, z], seat.out, [seat.stand]) ?? [[x, z], seat.out, seat.stand]);
          meetingStore.set({ seat: mySeat });
        } else if (!inHall(x, z)) {
          const path = walkPath([x, z], HALL_ENTRY);
          if (!path) {
            meetingStore.set({ notice: "Can't find the way into the hall from here." });
            drop();
            return;
          }
          leg.current = { kind: "entry", seat: null };
          walkLocal(path);
          waited.current = 0;
        } else {
          // In the hall, waiting for the room to give a seat.
          leg.current = null;
          waited.current += dt;
          // The room seats me once it has my place in the hall, which a slow page sends late: an
          // invited person waits while a seat is free, and gives up only when they are all taken.
          const invited = roleOf(s.view, me) !== "none";
          const seated = s.view.present.filter((p) => p.seat !== null).length;
          const full = seated >= MEETING_SEAT_COUNT - 1;
          if (waited.current > (invited && !full ? SEAT_WAIT_FREE : SEAT_WAIT)) {
            meetingStore.set({ notice: !invited ? "You're not in this meeting yet. Ask the host to let you in." : full ? "All 11 seats are taken. You can stand anywhere in the hall." : "The room didn't give you a seat. Press Join again." });
            drop();
            return;
          }
        }
        lock(true);
      }
      return;
    }

    // --- Seated, sitting down, getting up ----------------------------------------------------------
    if (s.phase === "rise" && (b.mode === "seated" || b.mode === "sit")) body.current = { mode: "rise", seat: b.mode === "sit" ? b.seat : b.seat, t: 0, walked: 0 };
    const nb = body.current;
    if (nb.mode === "free") {
      drop();
      return;
    }
    lock(true);
    const seat = userSeatFor(nb.seat);
    if (nb.mode === "sit") {
      nb.t += dt;
      const u = Math.min(nb.t / SEAT_TIME, 1);
      playerControl.puppet = seatPuppet(seat, u, u > 0.25 ? "sit" : "idle");
      if (u >= 1) {
        body.current = { mode: "seated", seat: nb.seat, t: 0 };
        meetingStore.set({ phase: "seated", look: 0 });
        releaseMouse(true);
      }
    } else if (nb.mode === "seated") {
      playerControl.puppet = seatPuppet(seat, 1, "sit");
    } else if (nb.mode === "rise") {
      nb.t += dt;
      const u = Math.min(nb.t / SEAT_TIME, 1);
      if (u < 1) playerControl.puppet = seatPuppet(seat, 1 - u, "idle");
      else {
        const [sx, sz] = seat.stand;
        const [ox, oz] = seat.out;
        const len = Math.hypot(ox - sx, oz - sz);
        nb.walked = Math.min(nb.walked + STEP_SPEED * dt, len);
        const k = len > 1e-6 ? nb.walked / len : 1;
        const [wx, wz] = localToWorld(sx + (ox - sx) * k, sz + (oz - sz) * k);
        const yaw = len > 0.05 ? Math.atan2(ox - sx, oz - sz) : seat.yaw;
        playerControl.puppet = { x: wx, z: wz, yaw: localYawToWorld(yaw), y: floorY(MEETING_LEVEL, frameLot().baseY), clip: k < 1 ? "walk" : "idle", speed: k < 1 ? STEP_SPEED : 0 };
        if (k >= 1) {
          drop();
          if (modeStore.get() === "explore" && !hubUi.get().open) armMouseLook();
        }
      }
    }
  }, -1);

  // Development only: `__meeting.stress(n)` for the perf budget with a full table.
  return import.meta.env.DEV ? <DiscStress /> : null;
}
