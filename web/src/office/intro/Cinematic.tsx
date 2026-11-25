// The title screen's background: a short film of the player's morning, drawn live by the real
// scene (so the world, the lobby and the top floor are warm before Enter). Hard cuts between
// moving shots; a dip to black only where the loop starts again:
//
//   flyover   high over the sea, the whole island ahead: the player's helicopter comes in over
//             the camera and runs on toward the island
//   landing   low at the helipad's corner: it flares, hovers and sets down
//   exit      beside the cabin, rotor slowing: the door slides open and the player steps down and
//             walks out ahead of the tail (heliFilm.ts has the flight and the choreography)
//   approach  a low hero shot, the player crossing the plaza to the doors
//   lobby     cut inside: the player walks in through the front doors
//   arrive    cut to the top floor: out of the lift and round the sitting group toward the desk
//   seated    cut: in the CEO's chair, the camera easing in across the desk
//
// The player walks at one steady pace along routes that are checked against each floor's
// walkable map (routes.ts), so the walk clip never speeds up or flickers and nobody walks through
// the furniture. The timeline runs before the explorer's frame (so placements at a cut land in
// that frame); the camera is aimed after it (introAim), so a tracking shot never lags the body.
//
// A shot whose floor is not ready yet holds the one before it a little; if it still is not, the
// loop starts over. The player shots wait for the character; after Enter only the flyover runs.
// While the film has the camera it flies the helicopter (heli/heliState.ts: `filmHeli`); after
// Enter the helicopter stands parked on the pad.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { MathUtils, Vector3 } from "three";
import { playerControl, playerPose } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { findSpawn } from "../explore/walkable";
import { floorY } from "../interior/dimensions";
import { frameLot, localToWorld, localYawToWorld } from "../interior/hqFrame";
import { interiorStore } from "../interior/interiorStore";
import { CEO_LEVEL } from "../interior/specialFloors";
import { LOTS } from "../world/city";
import { introAim } from "./aim";
import { introFade } from "./fade";
import { introStore } from "./introStore";
import { CEO_CHAIR, ceoRoute, FILM_PACE, LOBBY_ROUTE, type Point } from "./routes";
import { filmHeli } from "../heli/heliState";
import { shadowFocus } from "../world/shadows/ShadowSystem";
import { HELIPAD_AT, helipadTop } from "../world/helipadSite";
import {
  EXIT_TIME,
  exitCamera,
  exitHeli,
  exitRoute,
  FLYOVER_TIME,
  flyover,
  LANDING_TIME,
  overview,
  landing,
  type Passenger,
  passenger,
  WALK_AT,
} from "./heliFilm";

type Frame = { pos: Vector3; look: Vector3 };
type Shot = {
  duration: number;
  /** Needs the player character on screen. */
  player: boolean;
  /** Dip to black at the start / end of the shot (only round the loop's restart). */
  fadeIn?: boolean;
  fadeOut?: boolean;
  /** True once the shot can start (its floor is mounted and warm). */
  ready?(): boolean;
  /** Called once, at the cut. */
  setup?(): void;
  /**
   * Every frame, before the player moves: the helicopter's pose for `t` seconds into the shot (and
   * anything the shot drives on the player). Without it the helicopter waits on the pad, door open.
   */
  heli?(t: number): void;
  /** Every frame, after the player moved: `t` seconds into the shot, `k` the same as 0..1. */
  frame(t: number, k: number, out: Frame): void;
};

const FADE = 0.6;
/** Longest a shot is held while the next one's floor gets ready, seconds. */
const HOLD = 6;
const ease = (k: number) => k * k * (3 - 2 * k);

/** A point in the HQ's own frame (metres; `y` above the floor of `level`) in world space. */
function hq(level: number, x: number, y: number, z: number, out: Vector3): Vector3 {
  const [wx, wz] = localToWorld(x, z);
  return out.set(wx, floorY(level, frameLot().baseY) + y, wz);
}

/** Puts the player at the start of an HQ-local route, facing along it, and walks it. */
function walkLocal(route: readonly Point[]) {
  const pts = route.map((p) => {
    const [x, z] = localToWorld(p.x, p.z);
    return { x, z };
  });
  walkWorld(pts);
}

/** Puts the player at the start of a world route, facing along it, and walks it. */
function walkWorld(pts: { x: number; z: number }[]) {
  const [a, b] = pts;
  playerControl.glide = null;
  playerControl.act = null;
  playerControl.puppet = null;
  playerControl.place = { x: a.x, z: a.z, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  playerControl.walk = { points: pts.slice(1), speed: FILM_PACE };
}

export function Cinematic() {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3 } | null;
  const shots = useMemo<Shot[]>(() => {
    const lot = LOTS[0];
    const spawn = findSpawn();
    // The HQ's front (out through its doors) and its right, on the ground.
    const F = new Vector3(Math.sin(lot.ry), 0, Math.cos(lot.ry));
    const R = new Vector3(Math.cos(lot.ry), 0, -Math.sin(lot.ry));
    const at = (along: number) => ({ x: spawn.x + F.x * along, z: spawn.z + F.z * along });
    const plaza = [at(3.2), at(-2.4)];
    const p = new Vector3();

    const heli = filmHeli.pose;
    const who: Passenger = { x: 0, y: 0, z: 0, yaw: 0, clip: "sit" };
    const scratch = { pos: new Vector3(), look: new Vector3() };
    const pad = new Vector3(HELIPAD_AT.x, 0, HELIPAD_AT.z);
    let walking = false;
    // The player rides in the left rear seat while the helicopter flies (only behind the menu:
    // after Enter the player waits at the spawn for the fly-in).
    const seated = () => {
      if (introStore.get() !== "menu") return;
      passenger(0, heli, who);
      playerControl.puppet = { x: who.x, z: who.z, yaw: who.yaw, y: who.y, clip: who.clip };
    };

    return [
      {
        duration: FLYOVER_TIME,
        player: false,
        fadeIn: true,
        setup() {
          // Back outside, standing at the start of the walk; the lobby warms for the cut in.
          playerControl.act = null;
          playerControl.walk = null;
          playerControl.puppet = null;
          if (interiorStore.get().active) interiorStore.exit();
          if (introStore.get() === "menu") {
            playerControl.glide = null;
            playerControl.place = { x: plaza[0].x, z: plaza[0].z, yaw: spawn.yaw + Math.PI };
            interiorStore.prepare(0);
          }
        },
        heli(t) {
          flyover(t, heli, scratch);
          seated();
        },
        frame(t, _k, f) {
          if (introStore.get() === "menu") flyover(t, heli, f);
          else overview(t, f);
        },
      },
      {
        duration: LANDING_TIME,
        player: false,
        heli(t) {
          landing(t, heli, scratch);
          seated();
          // The near shadow map covers the pad, far from where the player stands.
          shadowFocus.at = pad.set(HELIPAD_AT.x, helipadTop(), HELIPAD_AT.z);
        },
        frame(t, _k, f) {
          landing(t, heli, f);
        },
      },
      {
        duration: EXIT_TIME,
        player: true,
        setup() {
          walking = false;
          playerControl.act = null;
          playerControl.walk = null;
          playerControl.glide = null;
        },
        heli(t) {
          exitHeli(t, heli);
          shadowFocus.at = pad.set(HELIPAD_AT.x, helipadTop(), HELIPAD_AT.z);
          if (t < WALK_AT) {
            // Held in the cabin, then turned to the doorway and down onto the pad.
            passenger(t, heli, who);
            playerControl.puppet = { x: who.x, z: who.z, yaw: who.yaw, y: who.y, clip: who.clip };
          } else if (!walking) {
            walking = true;
            walkWorld(exitRoute(heli));
          }
        },
        frame(t, _k, f) {
          exitCamera(t, heli, playerPose, f);
        },
      },
      {
        // Low and in front: the player strides toward the camera, the plaza behind.
        duration: 4,
        player: true,
        setup() {
          walkWorld(plaza);
        },
        frame(_t, k, f) {
          p.set(playerPose.x, playerPose.y, playerPose.z);
          f.pos.copy(p).addScaledVector(F, -(3.6 + 0.4 * k)).addScaledVector(R, 1.4 - 0.4 * k);
          f.pos.y = p.y + 0.75;
          f.look.copy(p);
          f.look.y = p.y + 1.45;
        },
      },
      {
        // Inside the lobby, looking back at the doors as the player comes in.
        duration: 4,
        player: true,
        ready: () => interiorStore.get().ready[0] === true,
        setup() {
          interiorStore.arrive(0);
          walkLocal(LOBBY_ROUTE);
          // The top floor warms while this shot runs.
          interiorStore.prepare(CEO_LEVEL);
        },
        frame(_t, k, f) {
          hq(0, 1.7 - 0.3 * k, 1.35, 8.4 + 0.6 * k, f.pos);
          f.look.set(playerPose.x, playerPose.y + 1.4, playerPose.z);
        },
      },
      {
        // The top floor, from behind the CEO's desk: out of the lift and round the sitting group.
        duration: 5,
        player: true,
        ready: () => interiorStore.get().ready[CEO_LEVEL] === true,
        setup() {
          interiorStore.arrive(CEO_LEVEL);
          walkLocal(ceoRoute());
        },
        frame(_t, k, f) {
          hq(CEO_LEVEL, -1.75 + 0.35 * k, 1.75 - 0.1 * k, 8.3 - 0.25 * k, f.pos);
          f.look.set(playerPose.x, playerPose.y + 1.35, playerPose.z);
        },
      },
      {
        // In the chair. A slow move in across the desk, the plaza through the window behind.
        duration: 6,
        player: true,
        fadeOut: true,
        setup() {
          playerControl.glide = null;
          playerControl.walk = null;
          const [x, z] = localToWorld(CEO_CHAIR.x, CEO_CHAIR.z);
          playerControl.place = { x, z, yaw: localYawToWorld(CEO_CHAIR.yaw) };
          playerControl.act = { clip: "sit", y: floorY(CEO_LEVEL, frameLot().baseY) + 0.02 };
        },
        frame(_t, k, f) {
          const e = ease(k);
          hq(CEO_LEVEL, 1.85 - 0.45 * e, 1.32 - 0.06 * e, 4.7 + 0.55 * e, f.pos);
          hq(CEO_LEVEL, CEO_CHAIR.x, 1.05, CEO_CHAIR.z, f.look);
        },
      },
    ];
  }, []);

  const s = useRef({
    index: 0,
    t: 0,
    held: 0,
    started: false,
    wanted: { pos: new Vector3(), look: new Vector3() },
    look: new Vector3(),
    snap: 0,
    black: 0,
    /** Dev only (`__film`): jump to a shot and a time in it, and hold the clock. */
    seek: null as { index: number; t: number } | null,
    paused: false,
    /** Dev only: a camera placed by hand instead of the shot's. */
    view: null as { pos: [number, number, number]; look: [number, number, number] } | null,
  });

  // Dev only: lets the console step through the film (checking a shot frame by frame).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const film = {
      seek: (index: number, t = 0) => void (s.current.seek = { index, t }),
      pause: (on = true) => void (s.current.paused = on),
      view: (pos: [number, number, number] | null, look?: [number, number, number]) => void (s.current.view = pos && look ? { pos, look } : null),
      get now() {
        return { index: s.current.index, t: s.current.t };
      },
    };
    (window as unknown as { __film?: unknown }).__film = film;
  }, []);

  // The camera, aimed once the player has moved this frame.
  const aim = useMemo(
    () => (rawDt: number) => {
      if (!introStore.holdsCamera()) return;
      const st = s.current;
      const dt = Math.min(rawDt, 0.1);
      const shot = shots[st.index];
      const k = MathUtils.clamp(st.t / shot.duration, 0, 1.15);
      shot.frame(st.t, k, st.wanted);
      if (import.meta.env.DEV && st.view) {
        st.wanted.pos.set(...st.view.pos);
        st.wanted.look.set(...st.view.look);
        st.snap = 1;
      }
      if (st.snap > 0) {
        // A cut: no easing across it.
        camera.position.copy(st.wanted.pos);
        st.look.copy(st.wanted.look);
        st.snap -= 1;
      } else {
        // Light smoothing on the camera's own path; it trails a steady walk by a constant amount.
        const a = 1 - Math.exp(-dt / (shot.player ? 0.1 : 0.05));
        camera.position.lerp(st.wanted.pos, a);
        st.look.lerp(st.wanted.look, a);
      }
      camera.lookAt(st.look);
      // The fly-in and the world view start from where this camera looks.
      if (controls) controls.target.copy(st.look);
    },
    [shots, camera, controls],
  );
  useEffect(() => {
    introAim.run = aim;
    return () => {
      if (introAim.run === aim) introAim.run = null;
    };
  }, [aim]);

  // The timeline: before the explorer's frame, so a placement made at a cut lands in this frame.
  useFrame((_, rawDt) => {
    if (!introStore.holdsCamera()) {
      // The film has let go: the helicopter stands parked, the shadows follow the player again.
      if (filmHeli.active) {
        filmHeli.active = false;
        shadowFocus.at = null;
        playerControl.puppet = null;
      }
      return;
    }
    const st = s.current;
    const playerReady = modeStore.availability() === "ready";
    const loading = introStore.get() === "loading";
    const cut = (i: number) => {
      st.index = i;
      st.t = 0;
      st.held = 0;
      // Snap for two frames: the player's new spot lands during the first.
      st.snap = 2;
      // A hard cut hides behind three black frames (~50 ms, reads as a plain cut) while the
      // placement and any floor switch land.
      st.black = 3;
      shots[i].setup?.();
    };
    if (!st.started) {
      st.started = true;
      cut(0);
    }
    // After Enter only the overview runs, the helicopter already parked (the cut's black frames
    // hide the swap); before the character exists, only the shots without it.
    if (st.index !== 0 && (loading || (shots[st.index].player && !playerReady))) cut(0);

    // The shots keep to the clock even when frames are slow.
    if (st.seek) {
      const { index, t } = st.seek;
      st.seek = null;
      cut(index);
      st.t = t;
    } else if (!st.paused) st.t += Math.min(rawDt, 0.5);
    const shot = shots[st.index];
    if (st.t >= shot.duration) {
      const next = (st.index + 1) % shots.length;
      const n = shots[next];
      const usable = next === 0 || (playerReady && !loading);
      if (!usable) cut(0);
      else if (n.ready && !n.ready()) {
        // Hold this shot while the next floor gets ready; give up and start over after a while.
        st.held += Math.min(rawDt, 0.5);
        if (st.held > HOLD) cut(0);
      } else cut(next);
    }

    const now = shots[st.index];
    // The helicopter (and what the shot does with the player) for this moment of the shot.
    filmHeli.active = !loading;
    shadowFocus.at = null;
    if (loading) {
      // Parked on the pad while the bar fills: the camera flies in to the player from the overview.
    } else if (now.heli) now.heli(st.t);
    else {
      // On the pad after the walk out: door open, rotor running down.
      exitHeli(EXIT_TIME, filmHeli.pose);
      filmHeli.pose.wash = 0;
    }
    const into = now.fadeIn ? 1 - st.t / FADE : 0;
    const out = now.fadeOut ? 1 - (now.duration - st.t) / FADE : 0;
    const cutting = st.black > 0 ? 1 : 0;
    if (st.black > 0) st.black -= 1;
    introFade.set(MathUtils.clamp(Math.max(into, out, cutting, 0), 0, 1));

    // No character yet: the explorer is not running, so aim here.
    if (!playerReady) aim(rawDt);
  }, -2);
  return null;
}
