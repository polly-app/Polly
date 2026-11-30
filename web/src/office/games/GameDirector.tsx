// The Game Room's clock inside the world canvas (spec game-room-play, part B; priority -1, before
// the Explorer, like the meeting's director). On HQ level 26 only:
//
//  - Five times a second: which station's prompt circle I stand in, and whether I am in the
//    drawing corner (the store's `near` and `inCorner`).
//  - Chess: in a table's lobby or game I walk to my chair and sit (seatPlayer.ts); out of it, or
//    when I close the finished game, I stand up.
//  - Leaving the floor, a teleport or the lift lets go of the seat and the game camera at once.

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { kindOf } from "../../shared/net";
import { armMouseLook, lookStore, releaseMouse } from "../explore/input";
import { modeStore } from "../explore/mode";
import { hubUi } from "../hub/hubUi";
import { playerControl, playerPose } from "../explore/Explorer";
import { worldToLocal } from "../interior/hqFrame";
import { setGameCamera } from "./gameCamera";
import { cursorWanted } from "./cursor";
import { gameStore, me, mySeat, myStation } from "./gameStore";
import { dropSeat, holdPlayer, seatState, sitAt, standUp, stepSeat } from "./seatPlayer";
import { chessSeat, inCorner, nearStation, onGameFloorNow } from "./stations";

export function GameDirector() {
  const every = useRef(0);
  const wasMine = useRef<string | null>(null);
  const cursorFor = useRef<string | null>(null);

  useEffect(
    () => () => {
      dropSeat();
      holdPlayer("station", false);
    },
    [],
  );

  useFrame((_, rawDt) => {
    const here = onGameFloorNow();
    const s = gameStore.get();
    if (!here) {
      if (s.near !== null || s.inCorner) gameStore.set({ near: null, inCorner: false });
      if (seatState().phase !== "off") dropSeat();
      if (cursorFor.current) cursorFor.current = null;
      holdPlayer("station", false);
      return;
    }
    // A teleport or the lift took me away from the chair.
    if (seatState().phase !== "off" && (playerControl.place !== null || playerControl.glide !== null)) dropSeat();

    every.current -= rawDt;
    if (every.current <= 0) {
      every.current = 0.2;
      const [x, z] = worldToLocal(playerPose.x, playerPose.z);
      const near = nearStation(x, z);
      const corner = inCorner(x, z);
      if (near !== s.near || corner !== s.inCorner) gameStore.set({ near, inCorner: corner });

      const id = me();
      const mine = myStation(s, id);
      // Chess: sit at my side of the table while I am in its lobby or game.
      const v = mine ? s.views[mine] : null;
      const seat = mine && v && kindOf(mine) === "chess" ? mySeat(v, id) : -1;
      const pose = mine && seat >= 0 ? chessSeat(mine, seat) : null;
      const key = pose ? `${mine}:${seat}` : null;
      const held = seatState();
      if (key && pose && held.key !== key && (held.phase === "off" || held.phase === "rise")) sitAt(key, pose);
      else if (!key && held.phase !== "off" && held.phase !== "rise") standUp();
      // Out of every game: no game camera, no held keys.
      if (wasMine.current && !mine) {
        setGameCamera(null);
        holdPlayer("darts", false);
        holdPlayer("bowling", false);
      }
      wasMine.current = mine;
      // The cursor: free while a game's card wants clicks (cursorWanted), mouse look back after.
      const want = cursorWanted(s, mine, corner, id);
      if (want !== cursorFor.current) {
        if (want && !cursorFor.current) releaseMouse(true);
        else if (!want && cursorFor.current && modeStore.get() === "explore" && !hubUi.get().open && seatState().phase === "off") armMouseLook();
        cursorFor.current = want;
      } else if (want && lookStore.get().looking) {
        // A click on the world while a card waits (Start, after scanning the phone): the cursor stays.
        releaseMouse(true);
      }
      // At a station (not the drawing corner, which is left by walking out) my keys are held.
      holdPlayer("station", !!mine && kindOf(mine) !== "draw");
    }
    stepSeat(rawDt);
  }, -1);

  return null;
}
