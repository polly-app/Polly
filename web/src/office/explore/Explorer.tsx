// The playable character and its camera. One Character, moved imperatively every frame.
//
// Camera states: following the character (explore), handed to the orbit controls (world view),
// or flying between the two. Both flights move along a spherical path around the character
// (shortest way round in yaw, logarithmic in distance), so they read as one continuous dolly.
import { useFrame, useThree } from "@react-three/fiber";
import { Component, type ReactNode, type RefObject, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { type Group, MathUtils, type PerspectiveCamera, Vector3 } from "three";
import { Character } from "../characters/Character";
import { type ClipName } from "../characters/catalog";
import { type BowlPose, createMotion, type Motion } from "../characters/pose";
import type { Appearance } from "../characters/appearance";
import { FOCUS_EVENT, useCharacterState } from "../characters/store";
import { CAM, FLIGHT, JUMP_SPEED, LANDING_TIME, RUN_SPEED, SOFT_LANDING } from "./constants";
import {
  backDirection,
  clearDistance,
  clearOutYaw,
  clearSpan,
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
import { armMouseLook, attachMouseLook, exploreInput, lookMotion } from "./input";
import { buildingKey } from "../interior/building";
import { interiorCameraWorld } from "./interiorCamera";
import { theaterCamera } from "../voice/theater";
import { applyHandoff, talkCamera } from "../talk/talkCamera";
import { seatCamera } from "../meeting/SeatCamera";
import { gameCamera, gameHidesPlayer } from "../games/gameCamera";
import { interiorSlideWorld } from "./interiorObstacles";
import { modeStore } from "./mode";
import { introAim } from "../intro/aim";
import { introStore } from "../intro/introStore";
import { initialOcclusion, OCCLUSION, stepOcclusion } from "./occlusionEase";
import { createPlayer, type Locomotion, locomotionFor, NO_INPUT, realWorld, stepPlayer } from "./movement";
import { spreadSpawn, surfaceHeight } from "./walkable";
import { CAMERA_BLEND_TIME, INTERIOR_CAM, RIDE_CAM } from "../interior/dimensions";
import { DOLLHOUSE, dollhouseCenter } from "../interior/dollhouse";
import { type CameraTarget, interiorSession, interiorStore } from "../interior/interiorStore";
import { LOTS, lotPoint } from "../world/city";
import { raycastBuildings } from "../world/colliders";
import { playerBody, SEATED_BODY_HEIGHT, STANDING_BODY_HEIGHT } from "../characters/labelOcclusion";
import { RIDE, RIDE_CAMERA } from "./ride/rideConstants";
import { pressRideKey, RIDE_VIEW, rideControl, rideDebug } from "./ride/rideController";
import { registerDevArea } from "../dev/areas";

/** Where the player stands and the way it faces, shared with the world-view orbit target and the map. */
export const playerPose = { x: 0, y: 0, z: 0, yaw: 0 };

/** The player's body: clip, ground speed and jump tuck. Read by multiplayer to show the player to others. */
export const playerMotion: { clip: ClipName; speed: number; air: number } = { clip: "idle", speed: 0, air: 0 };

/**
 * Lets other code take hold of the player: the HQ interior locks input during a lift ride, moves
 * the player to a point (`glide`) and puts it down somewhere else (`place`). World coordinates.
 * Requests are consumed on the next frame.
 */
export const playerControl: {
  /** True: keyboard input and mouse look are ignored. */
  locked: boolean;
  /**
   * `cam`: the camera's yaw after the placement, when it should not sit straight behind the player.
   * `keepCam`: the camera keeps its yaw and moves with the player (a lift ride's swap from one
   * cabin to the same cabin on another floor: nothing on screen should move). `before` runs in the
   * same frame, just before the player is moved (the ride swaps the floor there, so the new floor
   * and the new position are drawn together).
   */
  place: { x: number; z: number; yaw: number; cam?: number; keepCam?: boolean; before?: () => void } | null;
  /** `turn`: the camera turns to `yaw` on its own, over this many seconds (smootherstep), instead of with the glide. */
  glide: { x: number; z: number; yaw: number; duration: number; turn?: number } | null;
  /** While set, the follow camera eases to this distance and pitch and looks `ahead` metres in
   * front of the player, so the player's body does not hide what they face (the game floor). */
  view: { dist: number; pitch: number; ahead: number } | null;
  /** While set, the body plays this clip with its feet at world height `y` (the title screen's
   * cinematic seats the player in the CEO's chair). Cleared by whoever set it. */
  act: { clip: ClipName; y: number } | null;
  /** Walks the player along these world points at a steady `speed` (m/s), turning smoothly toward
   * each one; no collision, so the caller picks a clear route. Cleared on arrival. */
  walk: { points: { x: number; z: number }[]; speed: number } | null;
  /**
   * While set, the body is held exactly here every frame, with no physics (seated in an armchair,
   * getting up from it): world `x`, `z`, facing `yaw`, feet at world height `y`, playing `clip`
   * (`speed` m/s for a walk clip). The talk scene writes it each frame and clears it to hand the
   * body back, on a walkable point.
   */
  puppet: { x: number; z: number; yaw: number; y: number; clip: ClipName; speed?: number; bowl?: BowlPose } | null;
} = { locked: false, place: null, glide: null, view: null, act: null, walk: null, puppet: null };

type Glide = {
  fx: number;
  fz: number;
  fyaw: number;
  /** The camera's yaw at the start: it turns to face the same way as the player during the glide. */
  fcam: number;
  tx: number;
  tz: number;
  tyaw: number;
  t: number;
  duration: number;
};

/** Camera distance and pitch that go with each camera target. */
const settingsFor = (target: CameraTarget) =>
  target === "interior" ? INTERIOR_CAM : target === "ride" ? RIDE_CAM : { dist: CAM.defaultDist, pitch: CAM.defaultPitch };

const smooth = (t: number) => t * t * (3 - 2 * t);

type OrbitLike = { target: Vector3; update(): void };

type Flight = {
  kind: "in" | "out";
  t: number;
  duration: number;
  from: Rig;
  fromLook: Vector3;
  /** Out to world view: the yaw to land at (behind the player, or the nearest clear way round). */
  outYaw: number;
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
  const spawn = useMemo(() => spreadSpawn(), []);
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
  const scene = useThree((s) => s.scene);
  const controls = useThree((s) => s.controls) as unknown as OrbitLike | null;

  const v = useMemo(
    () => ({ head: new Vector3(), pivot: new Vector3(), back: new Vector3(), look: new Vector3(), tmp: new Vector3(), doll: new Vector3() }),
    [],
  );
  const follow = useRef({ dist: CAM.defaultDist as number, lastLookInput: -Infinity, initialised: false });
  /** The camera distance easing in and out around whatever gets between it and the character. */
  const occlusion = useRef(initialOcclusion(CAM.defaultDist));
  /** The explore camera easing between outdoor, interior and ride settings (distance and pitch). */
  const viewed = useRef(false);
  const blend = useRef({ target: "outdoor" as CameraTarget, t: 1, fromDist: CAM.defaultDist as number, fromPitch: CAM.defaultPitch as number });
  /** The rig at the start of a lift ride, while a ride runs; `peaked` once the ride rig was reached. */
  const rideCam = useRef<{ fromDist: number; fromPitch: number; peaked: boolean } | null>(null);
  const glide = useRef<Glide | null>(null);
  /** A camera turn requested with a glide (`turn`), eased on its own clock. */
  const camTurn = useRef<{ from: number; to: number; t: number; duration: number } | null>(null);
  const rayWorld = useRef<{ key: string; world: ReturnType<typeof interiorCameraWorld> } | null>(null);
  const flight = useRef<Flight | null>(null);
  /** The camera's own field of view, before the riding widening. */
  const baseFov = useRef<number | null>(null);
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
    const to = kind === "in" ? rig.current.dist : interiorSession.active ? DOLLHOUSE.dist : FLIGHT.outDist;
    if (kind === "in") {
      // Arrive behind the character, looking where it faces.
      rig.current = { ...defaultRig(player.current.yaw), dist: rig.current.dist };
      follow.current.dist = rig.current.dist;
      occlusion.current = initialOcclusion(rig.current.dist);
      v.head.copy(head);
    }
    const outYaw = kind === "out" && !interiorSession.active ? clearOutYaw(head, rig.current.yaw, FLIGHT.outPitch, FLIGHT.outDist) : rig.current.yaw;
    flight.current = { kind, t: 0, duration: flightTime(from.dist, to), from, fromLook, outYaw };
    modeStore.setFlying(true);
  };

  useEffect(() => {
    modeStore.setAvailability("ready");
    // Behind the title screen the cinematic has the camera: the fly-in waits for Enter.
    if (modeStore.get() === "explore" && !introStore.holdsCamera()) startFlight("in");
    const offIntro = introStore.subscribe(() => {
      const phase = introStore.get();
      if (phase === "loading") {
        // Back to the start for the fly-in, wherever the title screen's shots left the player
        // (on the plaza, at the helipad, in the lobby, or seated on the top floor).
        playerControl.glide = null;
        playerControl.walk = null;
        playerControl.act = null;
        playerControl.puppet = null;
        interiorStore.prepare(null);
        if (interiorStore.get().active) interiorStore.exit();
        playerControl.place = { x: spawn.x, z: spawn.z, yaw: spawn.yaw };
      } else if (phase === "entering" && modeStore.get() === "explore" && !flight.current) startFlight("in");
    });
    const off = modeStore.subscribe(() => {
      if (introStore.holdsCamera()) return;
      const mode = modeStore.get();
      const f = flight.current;
      const want: Flight["kind"] = mode === "explore" ? "in" : "out";
      const there = settled.current === (want === "in" ? "follow" : "orbit");
      if (f ? f.kind !== want : !there) startFlight(want);
    });
    return () => {
      off();
      offIntro();
      modeStore.setFlying(false);
      modeStore.setAvailability("loading");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dev only: lets the console move the player and the camera (testing walls, edges).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __explore?: unknown }).__explore = { player: player.current, rig, camera, raycastBuildings, LOTS, lotPoint, surfaceHeight, ride: rideDebug, group, gl, scene };
  }, [camera, gl, scene]);

  // "Focus characters" from the native app or the avatar panel: back to explore, behind the player.
  useEffect(() => {
    const onFocus = () => {
      if (modeStore.get() === "explore") {
        // Behind the player, at whatever distance and pitch the current place calls for.
        const here = settingsFor(interiorSession.cameraTarget);
        rig.current = { yaw: player.current.yaw, pitch: here.pitch, dist: here.dist };
        blend.current = { target: interiorSession.cameraTarget, t: 1, fromDist: here.dist, fromPitch: here.pitch };
      } else modeStore.set("explore");
    };
    window.addEventListener(FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(FOCUS_EVENT, onFocus);
  }, []);

  // F at a scooter (or on one): ahead of the other F prompts, which can't be used from a scooter.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== "KeyF" || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      if (modeStore.get() !== "explore" || modeStore.flying() || playerControl.locked) return;
      if (!pressRideKey()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", down, true);
    return () => window.removeEventListener("keydown", down, true);
  }, []);

  // Mouse look and zoom, in explore mode once the camera has landed.
  useEffect(
    () =>
      attachMouseLook(
        gl.domElement,
        () => modeStore.get() === "explore" && !modeStore.flying() && !playerControl.locked,
        (dx, dy) => {
          // Applied once per frame, smoothed (see useFrame).
          lookMotion.dx += dx;
          lookMotion.dy += dy;
          follow.current.lastLookInput = performance.now() / 1000;
        },
      ),
    [gl],
  );

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const exploring = modeStore.get() === "explore";
    const s = player.current;

    // Mouse look: everything the hand moved since the last frame, lightly smoothed.
    if (exploring && !modeStore.flying() && !playerControl.locked) {
      const [lx, ly] = lookMotion.take(rawDt);
      if (lx !== 0 || ly !== 0) rig.current = lookRig(rig.current, lx, ly);
    } else lookMotion.clear();

    // --- Character ---------------------------------------------------------------------------
    // Inside the HQ the player walks the interior; outdoors, the island.
    const world = interiorSession.active ? interiorSlideWorld : realWorld;
    const control = playerControl;
    const placed = control.place;
    if (placed) {
      control.place = null;
      glide.current = null;
      placed.before?.();
      const was = { x: s.x, y: s.y, z: s.z };
      s.x = placed.x;
      s.z = placed.z;
      s.yaw = placed.yaw;
      s.y = (interiorSession.active ? interiorSlideWorld : realWorld).groundHeight(s.x, s.z);
      s.speed = 0;
      s.moved = 0;
      s.vy = 0;
      s.grounded = true;
      visualY.current = s.y;
      if (placed.keepCam && follow.current.initialised) {
        // Carry the camera with the body: same yaw, same offset, same occlusion.
        v.head.x += s.x - was.x;
        v.head.y += s.y - was.y;
        v.head.z += s.z - was.z;
      } else {
        camTurn.current = null;
        rig.current = { ...rig.current, yaw: placed.cam ?? placed.yaw };
        follow.current.initialised = false; // snap the camera, don't sweep it across the room
      }
    }
    const asked = control.glide;
    if (asked) {
      control.glide = null;
      camTurn.current = asked.turn ? { from: rig.current.yaw, to: asked.yaw, t: 0, duration: asked.turn } : null;
      glide.current = { fx: s.x, fz: s.z, fyaw: s.yaw, fcam: rig.current.yaw, tx: asked.x, tz: asked.z, tyaw: asked.yaw, t: 0, duration: Math.max(asked.duration, 1e-3) };
    }
    let input = exploring && !control.locked ? exploreInput.snapshot() : { ...NO_INPUT };
    const jump = exploreInput.takeJump();
    const free = exploring && !control.locked && !flight.current && !modeStore.flying() && !introStore.holdsCamera();

    // The scooter: getting on, riding, getting off. While it owns the body, it moves it.
    const scoot = rideControl.frame(dt, {
      s,
      m: motion.current,
      g: group.current,
      input,
      jump: free && jump,
      exploring: free,
      taken: !!(placed || asked || control.walk || control.puppet || control.act),
      glide: (x, z, yaw, duration) => {
        glide.current = { fx: s.x, fz: s.z, fyaw: s.yaw, fcam: rig.current.yaw, tx: x, tz: z, tyaw: yaw, t: 0, duration };
      },
      view: (on) => {
        control.view = on ? RIDE_VIEW : null;
      },
    });
    // The rider's limbs on this frame's bar, if the body was posed before the scooter moved.
    motion.current.refreshRider?.();
    if (scoot.holdInput || scoot.owns) input = { ...NO_INPUT };
    if (scoot.thrown > 0) {
      // Thrown off: stumble on forward and land in a deep squat.
      s.speed = scoot.thrown;
      landing.current = { t: 0, duration: LANDING_TIME * 1.6, strength: 1 };
    }
    if (exploring && !control.locked && s.grounded && !flight.current && !scoot.riding) input.jump = jump;
    // Where the body stood before the step: a scripted walk moves from here, so leftover
    // momentum from the step never adds to its pace.
    const beforeX = s.x;
    const beforeZ = s.z;
    const puppet = control.puppet;
    if (puppet) {
      glide.current = null;
      s.x = puppet.x;
      s.z = puppet.z;
      s.yaw = puppet.yaw;
      s.y = world.groundHeight(s.x, s.z);
      s.speed = puppet.speed ?? 0;
      s.moved = s.speed;
      s.vy = 0;
      s.grounded = true;
      visualY.current = s.y;
    }
    const events = puppet || scoot.owns ? { jumped: false, landed: false, impact: 0 } : stepPlayer(s, input, dt, rig.current.yaw, world);
    if (scoot.owns) {
      s.speed = scoot.speed;
      s.moved = scoot.speed;
      s.grounded = true;
      s.vy = 0;
    }
    const turn = camTurn.current;
    if (turn) {
      turn.t = Math.min(turn.t + dt / turn.duration, 1);
      const u = turn.t;
      rig.current.yaw = wrapAngle(turn.from + wrapAngle(turn.to - turn.from) * (u * u * u * (u * (u * 6 - 15) + 10)));
      if (turn.t >= 1) camTurn.current = null;
    }
    const gd = glide.current;
    if (gd) {
      // Moved by hand: no collision, the caller picked a free point. Walks, so the legs move.
      gd.t = Math.min(gd.t + dt / gd.duration, 1);
      const k = smooth(gd.t);
      const px = s.x;
      const pz = s.z;
      s.x = gd.fx + (gd.tx - gd.fx) * k;
      s.z = gd.fz + (gd.tz - gd.fz) * k;
      s.yaw = wrapAngle(gd.fyaw + wrapAngle(gd.tyaw - gd.fyaw) * k);
      // The ride camera looks the way the player faces (out through the doors), whatever way it
      // looked before: with the glide, or on its own slower clock when a turn was asked for.
      if (!camTurn.current) rig.current.yaw = wrapAngle(gd.fcam + wrapAngle(gd.tyaw - gd.fcam) * k);
      s.y = world.groundHeight(s.x, s.z);
      s.speed = gd.t < 1 ? Math.min(Math.hypot(s.x - px, s.z - pz) / Math.max(dt, 1e-3), RUN_SPEED) : 0;
      s.moved = s.speed;
      s.grounded = true;
      if (gd.t >= 1) glide.current = null;
    }
    // A scripted walk (the title screen): steady pace, so the walk clip plays at one speed.
    const walk = control.walk;
    if (walk && !gd) {
      s.x = beforeX;
      s.z = beforeZ;
      const to = walk.points[0];
      const dx = to.x - s.x;
      const dz = to.z - s.z;
      const d = Math.hypot(dx, dz);
      const step = walk.speed * dt;
      if (d <= step) {
        s.x = to.x;
        s.z = to.z;
        walk.points.shift();
        if (walk.points.length === 0) control.walk = null;
      } else {
        s.x += (dx / d) * step;
        s.z += (dz / d) * step;
      }
      if (d > 1e-3) s.yaw = wrapAngle(s.yaw + wrapAngle(Math.atan2(dx, dz) - s.yaw) * (1 - Math.exp(-dt / 0.14)));
      s.y = world.groundHeight(s.x, s.z);
      s.speed = control.walk ? walk.speed : 0;
      s.moved = s.speed;
      s.vy = 0;
      s.grounded = true;
    }

    const m = motion.current;
    if (events.landed && events.impact > SOFT_LANDING) {
      const k = MathUtils.clamp(events.impact / JUMP_SPEED, 0.4, 1.5);
      landing.current = { t: 0, duration: LANDING_TIME * k, strength: MathUtils.clamp(k * 0.75, 0.3, 1) };
    }
    const land = landing.current;
    land.t = Math.min(land.t + dt, land.duration);
    const p = land.t / land.duration;
    m.crouch = Math.max(p >= 1 ? 0 : land.strength * (p < 0.3 ? p / 0.3 : 1 - (p - 0.3) / 0.7), scoot.crouch);
    m.air += ((s.grounded ? 0 : s.vy > 0 ? 1 : 0.6) - m.air) * damp(dt, 0.07);
    m.speed = s.grounded ? Math.min(s.speed, s.moved) : Math.hypot(s.airVx, s.airVz);
    // A bowling delivery poses the body on top of the puppet's clip.
    m.bowl = control.puppet?.bowl ?? null;
    if (scoot.owns) {
      // On the scooter the rider pose (riderIk.ts) holds the body; no squat, tuck or stride.
      m.crouch = 0;
      m.air = 0;
      m.speed = 0;
    }

    if (s.grounded && !scoot.owns) locomotion.current = locomotionFor(s, locomotion.current);
    if (scoot.owns) locomotion.current = "idle";
    const nextClip: ClipName = scoot.clip ?? control.puppet?.clip ?? control.act?.clip ?? locomotion.current;
    setClip((c) => (c === nextClip ? c : nextClip));

    // Kerbs and forecourt edges change the height in one step; ease the body over them.
    const vis = visualY.current;
    visualY.current = scoot.owns || !s.grounded || Math.abs(s.y - vis) > 0.6 ? s.y : vis + (s.y - vis) * damp(dt, 0.06);
    const g = group.current;
    if (g && !scoot.owns) {
      g.position.set(s.x, control.puppet ? control.puppet.y : control.act ? control.act.y : visualY.current, s.z);
      g.rotation.set(0, s.yaw, 0);
    }
    playerPose.x = s.x;
    playerPose.y = s.y;
    playerPose.z = s.z;
    // Name tags hide behind the player's body (characters/labelOcclusion.ts).
    playerBody.x = s.x;
    playerBody.y = g ? g.position.y : s.y;
    playerBody.z = s.z;
    // Seated, the body is about a metre shorter: tags across a table (the meeting's) stay visible.
    playerBody.height = nextClip === "sit" ? SEATED_BODY_HEIGHT : STANDING_BODY_HEIGHT;
    playerBody.on = true;
    playerPose.yaw = s.yaw;
    playerMotion.clip = nextClip;
    playerMotion.speed = m.speed;
    playerMotion.air = m.air;

    // --- Camera ------------------------------------------------------------------------------
    const f = flight.current;
    // The title screen's cinematic owns the camera until Enter.
    if (!f && introStore.holdsCamera()) {
      follow.current.initialised = false;
      if (g) g.visible = true;
      introAim.run?.(rawDt);
      return;
    }
    if (!f && !exploring) {
      follow.current.initialised = false;
      if (g) g.visible = true;
      return; // The orbit controls own the camera.
    }
    // Theater view (voice-and-boardroom): the camera holds on the boardroom display.
    if (!f && theaterCamera(camera)) return;
    // Sitting with someone, or at the desk (office/talk), at the meeting table (office/meeting), or
    // at a game in the Game Room (office/games):
    // the scene places the camera. The rig keeps behind the body, so the follow camera takes over
    // from there when the scene lets go.
    if (!f && (talkCamera(camera, rawDt) || seatCamera(camera, rawDt) || gameCamera(camera, rawDt))) {
      if (g) g.visible = !gameHidesPlayer();
      // The follow camera picks up looking the way the staged one looks, so the hand back is a
      // short ease rather than a swing round the body.
      camera.getWorldDirection(v.look);
      rig.current.yaw = Math.atan2(v.look.x, v.look.z);
      follow.current.initialised = false;
      return;
    }

    // The orbit point trails the head; vertical more slowly, so jumps don't jolt the view.
    const target = headOf(v.tmp);
    if (!follow.current.initialised) {
      v.head.copy(target);
      follow.current.initialised = true;
      occlusion.current = initialOcclusion(rig.current.dist);
    }
    const kh = damp(dt, CAM.followTime);
    v.head.x += (target.x - v.head.x) * kh;
    v.head.z += (target.z - v.head.z) * kh;
    v.head.y += (target.y - v.head.y) * damp(dt, CAM.followTimeVertical);

    // Drift back behind a moving character once the mouse has been left alone.
    const r = rig.current;
    // On the scooter it swings round sooner and faster, and from further round.
    const idleMouse = performance.now() / 1000 - follow.current.lastLookInput > (scoot.riding ? RIDE_CAMERA.recentreDelay : CAM.recentreDelay);
    if (!f && s.grounded && s.moved > 1 && idleMouse) {
      const diff = wrapAngle(s.yaw - r.yaw);
      const rate = scoot.riding ? RIDE_CAMERA.recentreRate * Math.min(s.speed / RIDE.topSpeed, 1) : CAM.recentreRate * Math.min(s.speed / RUN_SPEED, 1);
      if (Math.abs(diff) < (scoot.riding ? 3 : 2.3)) r.yaw = wrapAngle(r.yaw + diff * damp(dt, 1 / (rate + 1e-3)));
    }

    // Ease distance and pitch toward the settings of the current place (outdoors, inside, in the lift).
    // During a ride the interior drives the blend from the ride clock (`rideBlend`: in while the doors
    // close, held, out while they open), so the camera moves with the doors, never ahead of a stall.
    const ride = rideCam.current;
    if (interiorSession.ride) {
      const rc = ride ?? (rideCam.current = { fromDist: r.dist, fromPitch: r.pitch, peaked: false });
      const w = interiorSession.rideBlend;
      if (w >= 1) rc.peaked = true;
      const base = rc.peaked ? INTERIOR_CAM : { dist: rc.fromDist, pitch: rc.fromPitch };
      r.dist = base.dist + (RIDE_CAM.dist - base.dist) * w;
      r.pitch = base.pitch + (RIDE_CAM.pitch - base.pitch) * w;
      // Keep the place blend settled on the current target, so it doesn't move again after the ride.
      blend.current = { target: interiorSession.cameraTarget, t: 1, fromDist: r.dist, fromPitch: r.pitch };
    } else if (ride) {
      rideCam.current = null;
    }
    const bl = blend.current;
    if (interiorSession.cameraTarget !== bl.target) {
      blend.current = { target: interiorSession.cameraTarget, t: 0, fromDist: r.dist, fromPitch: r.pitch };
    } else if (bl.t < 1) {
      bl.t = Math.min(bl.t + dt / CAMERA_BLEND_TIME, 1);
      const to = settingsFor(bl.target);
      const k = smooth(bl.t);
      r.dist = bl.fromDist + (to.dist - bl.fromDist) * k;
      r.pitch = bl.fromPitch + (to.pitch - bl.fromPitch) * k;
    }

    // A caller's view (the game floor) overrides the place's distance and pitch.
    const pv = playerControl.view;
    if (pv && !interiorSession.ride) {
      const k = damp(dt, 0.25);
      r.dist += (pv.dist - r.dist) * k;
      r.pitch += (pv.pitch - r.pitch) * k;
    } else if (!pv && viewed.current) blend.current = { target: interiorSession.cameraTarget, t: 0, fromDist: r.dist, fromPitch: r.pitch };
    viewed.current = !!pv;

    // Inside the HQ the camera collides with the interior, not with the island.
    let rw: ReturnType<typeof interiorCameraWorld> | undefined;
    if (interiorSession.active) {
      // Keyed by the building too (its prefix is empty for the HQ), so two buildings never share it.
      const key = `${buildingKey()}${interiorSession.level}:${interiorSession.seed}`;
      if (rayWorld.current?.key !== key) rayWorld.current = { key, world: interiorCameraWorld(interiorSession.level, interiorSession.seed) };
      rw = rayWorld.current.world;
    }

    shoulderPivot(v.head, r.yaw, v.pivot, rw?.cast);
    if (pv) v.pivot.x += Math.sin(r.yaw) * pv.ahead, v.pivot.z += Math.cos(r.yaw) * pv.ahead;
    backDirection(r.yaw, r.pitch, v.back);
    const span = clearSpan(v.pivot, v.back, r.dist, rw);
    const fl = follow.current;
    // Ease in when something gets in the way (never through it), ease back out once it's gone.
    const blocked = span.distance < r.dist - 1e-3 || span.limit < r.dist;
    occlusion.current = stepOcclusion(occlusion.current, blocked ? span : null, dt, { defaultDistance: r.dist, ...OCCLUSION });
    fl.dist = occlusion.current.distance;

    // Riding: the view widens with speed, and knocks (kerbs, landings, hits) give it a short shake.
    const cam = camera as PerspectiveCamera;
    if (cam.isPerspectiveCamera) {
      if (baseFov.current === null) baseFov.current = cam.fov;
      const want = baseFov.current + (scoot.riding ? RIDE_CAMERA.fovBoost * Math.min(scoot.speed / RIDE.sportSpeed, 1) : 0);
      if (Math.abs(cam.fov - want) > 0.01) {
        cam.fov += (want - cam.fov) * damp(dt, 0.3);
        cam.updateProjectionMatrix();
      }
    }
    if (!f) {
      camera.position.copy(v.pivot).addScaledVector(v.back, fl.dist);
      camera.lookAt(v.pivot);
      if (scoot.shake > 0.01) {
        const t = performance.now() / 1000;
        const a = scoot.shake * scoot.shake * 0.05;
        camera.position.y += Math.sin(t * 47) * a;
        camera.position.x += Math.sin(t * 31 + 1.3) * a * 0.6;
      }
      v.look.copy(v.pivot);
      // Out of a staged view (office/talk): eased from where it was.
      applyHandoff(camera, rawDt);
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
      const d = Math.min(mid.dist, Math.max(clearDistance(base, v.back, mid.dist, rw), fl.dist));
      camera.position.copy(base).addScaledVector(v.back, d);
      v.look.copy(f.fromLook).lerp(v.pivot, kLook);
    } else if (interiorSession.active) {
      // Out to the Dollhouse: up over the current floor, looking down at its middle. The tower
      // above the floor is clipped away, so nothing is in the way.
      const centre = dollhouseCenter(interiorSession.level, v.doll);
      const to: Rig = { yaw: r.yaw, pitch: DOLLHOUSE.pitch, dist: DOLLHOUSE.dist };
      const mid = mixRig(f.from, to, k);
      backDirection(mid.yaw, mid.pitch, v.back);
      const base = v.tmp.copy(target).lerp(centre, k);
      camera.position.copy(base).addScaledVector(v.back, mid.dist);
      v.look.copy(f.fromLook).lerp(centre, kLook);
    } else {
      const to: Rig = { yaw: f.outYaw, pitch: FLIGHT.outPitch, dist: FLIGHT.outDist };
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
        controls.target.copy(interiorSession.active ? dollhouseCenter(interiorSession.level, v.doll) : target);
        controls.update();
        follow.current.initialised = false;
      }
      modeStore.setFlying(false);
    }
  });

  return <PlayerCharacter appearance={appearance} action={clip} groupRef={group} motion={motion} />;
}

type PlayerProps = { appearance: Appearance; action: ClipName; groupRef: RefObject<Group | null>; motion: { current: Motion } };

/**
 * The player's character, swapped without a gap. A newly picked avatar (or the other gender's
 * clips) loads behind its own Suspense boundary while the last one that finished loading stays on
 * screen, so the Explorer never suspends: it would remount and put the player back at the spawn.
 */
function PlayerCharacter({ appearance, ...rest }: PlayerProps) {
  const [shown, setShown] = useState(appearance);
  return (
    <Suspense fallback={<Character appearance={shown} {...rest} />}>
      <Character appearance={appearance} {...rest} />
      <Loaded value={appearance} onLoaded={setShown} />
    </Suspense>
  );
}

/** Reports `value` once its Suspense boundary has resolved and committed. */
function Loaded<T>({ value, onLoaded }: { value: T; onLoaded: (v: T) => void }) {
  useEffect(() => onLoaded(value), [value, onLoaded]);
  return null;
}

// The dev hook's `player` area (spec dev-mcp): where the player is and what holds the body.
registerDevArea("player", () => {
  const s = interiorStore.get();
  return {
    pos: [playerPose.x, playerPose.y, playerPose.z],
    yaw: playerPose.yaw,
    mode: modeStore.get(),
    availability: modeStore.availability(),
    indoors: s.active,
    building: s.active ? s.building : null,
    floor: s.active ? s.level : null,
    riding: s.ride !== null,
    seated: playerControl.puppet !== null,
    pose: playerControl.puppet?.clip ?? playerMotion.clip,
    speed: playerMotion.speed,
    locked: playerControl.locked,
    walking: playerControl.walk !== null,
  };
});
