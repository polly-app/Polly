// The playable character and its camera. One Character, moved imperatively every frame.
//
// Camera states: following the character (explore), handed to the orbit controls (world view),
// or flying between the two. Both flights move along a spherical path around the character
// (shortest way round in yaw, logarithmic in distance), so they read as one continuous dolly.
import { useFrame, useThree } from "@react-three/fiber";
import { Component, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type Group, MathUtils, Vector3 } from "three";
import { Character } from "../characters/Character";
import { type ClipName } from "../characters/catalog";
import { createMotion } from "../characters/pose";
import { FOCUS_EVENT, useCharacterState } from "../characters/store";
import { CAM, FLIGHT, JUMP_SPEED, LANDING_TIME, RUN_SPEED, SOFT_LANDING } from "./constants";
import {
  backDirection,
  clearDistance,
  damp,
  defaultRig,
  easeInOut,
  lookRig,
  mixRig,
  type Rig,
  rigFrom,
  shoulderPivot,
  wrapAngle,
} from "./followCamera";
import { armMouseLook, attachMouseLook, exploreInput } from "./input";
import { modeStore } from "./mode";
import { createPlayer, type Locomotion, locomotionFor, NO_INPUT, stepPlayer } from "./movement";
import { findSpawn, surfaceHeight } from "./walkable";
import { LOTS, lotPoint } from "../world/city";
import { raycastBuildings } from "../world/colliders";

/** Where the player stands, shared with the world-view orbit target. */
export const playerPose = { x: 0, y: 0, z: 0 };

type OrbitLike = { target: Vector3; update(): void };

type Flight = {
  kind: "in" | "out";
  t: number;
  duration: number;
  from: Rig;
  fromLook: Vector3;
};

export class ExploreBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[explore] character assets failed to load; staying in world view", error);
    modeStore.setAvailability("failed");
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const flightTime = (a: number, b: number) =>
  MathUtils.clamp(0.75 + 0.3 * Math.log(Math.max(a, b) / Math.max(Math.min(a, b), 0.5)), FLIGHT.minTime, FLIGHT.maxTime);

export function Explorer() {
  const spawn = useMemo(findSpawn, []);
  const player = useRef(createPlayer(spawn.x, spawn.z, spawn.yaw));
  const rig = useRef<Rig>(defaultRig(spawn.yaw));
  const group = useRef<Group>(null);
  const motion = useRef(createMotion());
  const locomotion = useRef<Locomotion>("idle");
  const landing = useRef({ t: 1, duration: LANDING_TIME, strength: 0 });
  const visualY = useRef(player.current.y);
  const [clip, setClip] = useState<ClipName>("idle");
  const { user: appearance } = useCharacterState();
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const controls = useThree((s) => s.controls) as unknown as OrbitLike | null;

  const v = useMemo(
    () => ({ head: new Vector3(), pivot: new Vector3(), back: new Vector3(), look: new Vector3(), tmp: new Vector3() }),
    [],
  );
  const follow = useRef({ dist: CAM.defaultDist as number, lastLookInput: -Infinity, initialised: false });
  const flight = useRef<Flight | null>(null);
  /** Who has the camera when no flight is running. It starts on the world-view overview. */
  const settled = useRef<"follow" | "orbit">("orbit");

  const headOf = (out: Vector3) => {
    const s = player.current;
    return out.set(s.x, s.y + CAM.lookHeight, s.z);
  };

  /** Starts a flight from wherever the camera is now. */
  const startFlight = (kind: Flight["kind"]) => {
    const head = headOf(new Vector3());
    // What the camera is looking at now: the orbit target in world view, else straight ahead.
    const fromLook =
      kind === "in" && controls && !flight.current && settled.current === "orbit"
        ? controls.target.clone()
        : camera.getWorldDirection(new Vector3()).multiplyScalar(camera.position.distanceTo(head)).add(camera.position);
    const from = rigFrom(head, camera.position);
    const to = kind === "in" ? rig.current.dist : FLIGHT.outDist;
    if (kind === "in") {
      // Arrive behind the character, looking where it faces.
      rig.current = { ...defaultRig(player.current.yaw), dist: rig.current.dist };
      follow.current.dist = rig.current.dist;
      v.head.copy(head);
    }
    flight.current = { kind, t: 0, duration: flightTime(from.dist, to), from, fromLook };
    modeStore.setFlying(true);
  };

  useEffect(() => {
    modeStore.setAvailability("ready");
    if (modeStore.get() === "explore") startFlight("in");
    const off = modeStore.subscribe(() => {
      const mode = modeStore.get();
      const f = flight.current;
      const want: Flight["kind"] = mode === "explore" ? "in" : "out";
      const there = settled.current === (want === "in" ? "follow" : "orbit");
      if (f ? f.kind !== want : !there) startFlight(want);
    });
    return () => {
      off();
      modeStore.setFlying(false);
      modeStore.setAvailability("loading");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dev only: lets the console move the player and the camera (testing walls, edges).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __explore?: unknown }).__explore = { player: player.current, rig, camera, raycastBuildings, LOTS, lotPoint, surfaceHeight };
  }, [camera]);

  // "Focus characters" from the native app or the avatar panel: back to explore, behind the player.
  useEffect(() => {
    const onFocus = () => {
      if (modeStore.get() === "explore") rig.current = defaultRig(player.current.yaw);
      else modeStore.set("explore");
    };
    window.addEventListener(FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(FOCUS_EVENT, onFocus);
  }, []);

  // Mouse look and zoom, in explore mode once the camera has landed.
  useEffect(
    () =>
      attachMouseLook(
        gl.domElement,
        () => modeStore.get() === "explore" && !modeStore.flying(),
        (dx, dy) => {
          rig.current = lookRig(rig.current, dx, dy);
          follow.current.lastLookInput = performance.now() / 1000;
        },
      ),
    [gl],
  );

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const exploring = modeStore.get() === "explore";
    const s = player.current;

    // --- Character ---------------------------------------------------------------------------
    const input = exploring ? exploreInput.snapshot() : { ...NO_INPUT };
    const jump = exploreInput.takeJump();
    if (exploring && s.grounded && !flight.current) input.jump = jump;
    const events = stepPlayer(s, input, dt, rig.current.yaw);

    const m = motion.current;
    if (events.landed && events.impact > SOFT_LANDING) {
      const k = MathUtils.clamp(events.impact / JUMP_SPEED, 0.4, 1.5);
      landing.current = { t: 0, duration: LANDING_TIME * k, strength: MathUtils.clamp(k * 0.75, 0.3, 1) };
    }
    const land = landing.current;
    land.t = Math.min(land.t + dt, land.duration);
    const p = land.t / land.duration;
    m.crouch = p >= 1 ? 0 : land.strength * (p < 0.3 ? p / 0.3 : 1 - (p - 0.3) / 0.7);
    m.air += ((s.grounded ? 0 : s.vy > 0 ? 1 : 0.6) - m.air) * damp(dt, 0.07);
    m.speed = s.grounded ? s.speed : Math.hypot(s.airVx, s.airVz);

    if (s.grounded) locomotion.current = locomotionFor(s, locomotion.current);
    const nextClip: ClipName = locomotion.current;
    setClip((c) => (c === nextClip ? c : nextClip));

    // Kerbs and forecourt edges change the height in one step; ease the body over them.
    const vis = visualY.current;
    visualY.current = !s.grounded || Math.abs(s.y - vis) > 0.6 ? s.y : vis + (s.y - vis) * damp(dt, 0.06);
    const g = group.current;
    if (g) {
      g.position.set(s.x, visualY.current, s.z);
      g.rotation.y = s.yaw;
    }
    playerPose.x = s.x;
    playerPose.y = s.y;
    playerPose.z = s.z;

    // --- Camera ------------------------------------------------------------------------------
    const f = flight.current;
    if (!f && !exploring) {
      follow.current.initialised = false;
      if (g) g.visible = true;
      return; // The orbit controls own the camera.
    }

    // The orbit point trails the head; vertical more slowly, so jumps don't jolt the view.
    const target = headOf(v.tmp);
    if (!follow.current.initialised) {
      v.head.copy(target);
      follow.current.initialised = true;
    }
    const kh = damp(dt, CAM.followTime);
    v.head.x += (target.x - v.head.x) * kh;
    v.head.z += (target.z - v.head.z) * kh;
    v.head.y += (target.y - v.head.y) * damp(dt, CAM.followTimeVertical);

    // Drift back behind a moving character once the mouse has been left alone.
    const r = rig.current;
    const idleMouse = performance.now() / 1000 - follow.current.lastLookInput > CAM.recentreDelay;
    if (!f && s.grounded && s.speed > 1 && idleMouse) {
      const diff = wrapAngle(s.yaw - r.yaw);
      if (Math.abs(diff) < 2.3) r.yaw = wrapAngle(r.yaw + diff * damp(dt, 1 / (CAM.recentreRate * Math.min(s.speed / RUN_SPEED, 1) + 1e-3)));
    }

    shoulderPivot(v.head, r.yaw, v.pivot);
    backDirection(r.yaw, r.pitch, v.back);
    const clear = clearDistance(v.pivot, v.back, r.dist);
    const fl = follow.current;
    // Snap in when something gets in the way; ease back out once it's gone.
    fl.dist = clear < fl.dist ? clear : fl.dist + (Math.min(r.dist, clear) - fl.dist) * damp(dt, CAM.unblockTime);

    if (!f) {
      camera.position.copy(v.pivot).addScaledVector(v.back, fl.dist);
      camera.lookAt(v.pivot);
      v.look.copy(v.pivot);
      // Too close to see past the character (backed into a wall): hide it rather than fill the screen with it.
      if (g) g.visible = fl.dist > 0.9;
      return;
    }

    // --- Flight ------------------------------------------------------------------------------
    // Real time (not the clamped physics step), so a slow frame never stretches the flight.
    f.t = Math.min(f.t + Math.min(rawDt, 0.25) / f.duration, 1);
    const k = easeInOut(f.t);
    const kLook = easeInOut(Math.min(f.t * 1.35, 1));
    if (g) g.visible = true;
    if (f.kind === "in") {
      const to: Rig = { yaw: r.yaw, pitch: r.pitch, dist: fl.dist };
      const mid = mixRig(f.from, to, k);
      const base = v.tmp.copy(target).lerp(v.pivot, k);
      backDirection(mid.yaw, mid.pitch, v.back);
      const d = Math.min(mid.dist, Math.max(clearDistance(base, v.back, mid.dist), fl.dist));
      camera.position.copy(base).addScaledVector(v.back, d);
      v.look.copy(f.fromLook).lerp(v.pivot, kLook);
    } else {
      const to: Rig = { yaw: r.yaw, pitch: FLIGHT.outPitch, dist: FLIGHT.outDist };
      const mid = mixRig(f.from, to, k);
      backDirection(mid.yaw, mid.pitch, v.back);
      const d = Math.min(mid.dist, Math.max(clearDistance(target, v.back, mid.dist), 1));
      camera.position.copy(target).addScaledVector(v.back, d);
      v.look.copy(f.fromLook).lerp(target, kLook);
    }
    camera.lookAt(v.look);

    if (f.t >= 1) {
      flight.current = null;
      settled.current = f.kind === "in" ? "follow" : "orbit";
      if (f.kind === "in") armMouseLook();
      if (f.kind === "out" && controls) {
        controls.target.copy(target);
        controls.update();
        follow.current.initialised = false;
      }
      modeStore.setFlying(false);
    }
  });

  return <Character appearance={appearance} action={clip} groupRef={group} motion={motion} />;
}
