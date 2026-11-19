// The title screen's background: a short film of the player's morning, drawn live by the real
// scene (so the world, the lobby and the top floor are warm before Enter). Hard cuts between
// moving shots; a dip to black only where the loop starts again:
//
//   skyline   a slow push in toward the HQ over the water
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
// loop starts over. The player shots wait for the character; after Enter only the skyline runs.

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
    const base = Math.atan2(F.x, F.z);
    const at = (along: number) => ({ x: spawn.x + F.x * along, z: spawn.z + F.z * along });
    const plaza = [at(3.2), at(-2.4)];
    const p = new Vector3();

    return [
      {
        duration: 5.5,
        player: false,
        fadeIn: true,
        setup() {
          // Back outside, standing at the start of the walk; the lobby warms for the cut in.
          playerControl.act = null;
          playerControl.walk = null;
          if (interiorStore.get().active) interiorStore.exit();
          if (introStore.get() === "menu") {
            playerControl.glide = null;
            playerControl.place = { x: plaza[0].x, z: plaza[0].z, yaw: spawn.yaw + Math.PI };
            interiorStore.prepare(0);
          }
        },
        frame(_t, k, f) {
          const e = ease(k);
          const ang = base + 0.5 - 0.22 * e;
          const r = 230 - 55 * e;
          f.pos.set(Math.sin(ang) * r, 84 - 18 * e, Math.cos(ang) * r);
          f.look.set(0, 70 - 8 * e, 0);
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

  const s = useRef({ index: 0, t: 0, held: 0, started: false, wanted: { pos: new Vector3(), look: new Vector3() }, look: new Vector3(), snap: 0, black: 0 });

  // The camera, aimed once the player has moved this frame.
  const aim = useMemo(
    () => (rawDt: number) => {
      if (!introStore.holdsCamera()) return;
      const st = s.current;
      const dt = Math.min(rawDt, 0.1);
      const shot = shots[st.index];
      const k = MathUtils.clamp(st.t / shot.duration, 0, 1.15);
      shot.frame(st.t, k, st.wanted);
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
    if (!introStore.holdsCamera()) return;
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
    // After Enter (or before the character exists) only the skyline runs: cut to it at once.
    if (shots[st.index].player && (loading || !playerReady)) cut(0);

    // The shots keep to the clock even when frames are slow.
    st.t += Math.min(rawDt, 0.5);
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
