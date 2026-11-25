// The bowling lane's moving parts (spec game-room-play, C2): the ten pins (one instanced mesh), the
// bowled ball, the ready ball at the bowler's stand, the ball coming back up the return, and the
// pinsetter's sweep bar and deck. Each roll event is replayed here from the shared roll
// (`simulate` with the event's input, standing pins and seed, the same numbers the room scored),
// then the pinsetter clears the deck and the lane snaps to the room's `standingAfter`.
//
// Bowlers in the game get the lane camera: behind the bowler, after the ball to 60% of the lane,
// then on the pins until they settle. Watchers keep their own camera.
//
// Nothing runs per frame with the lane at rest: the frame loop is mounted only while a roll, the
// pinsetter or the ball return plays.

import { useFrame } from "@react-three/fiber";
import { type MutableRefObject, useEffect, useMemo, useRef, useState } from "react";
import { type Group, type InstancedMesh, Matrix4, type Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import type { BowlingView, GameEvent } from "../../../shared/net";
import { FULL_RACK, LANE, PIN_SPOTS } from "../../../shared/net/games/bowling/lane";
import { type RollResult, simulate } from "../../../shared/net/games/bowling/sim";
import type { bowling } from "../../../shared/net/games";
import { releaseMouse } from "../../explore/input";
import { playerControl } from "../../explore/Explorer";
import { localToWorld, localYawToWorld } from "../../interior/hqFrame";
import { paletteFor } from "../../interior/palette";
import { useTheme } from "../../interior/themeStore";
import { setGameCamera } from "../gameCamera";
import { aimOf, mySeat, onAim, onGameEvent, showCallout } from "../gameStore";
import { holdPlayer } from "../seatPlayer";
import type { LayerProps } from "../types";
import { ballY, bowlerSpot, downYaw, laneToLocal, readySpot, rightOf } from "./lane";
import { bowlingLocal, useBowlingLocal } from "./local";
import { ballGeometry, holesGeometry, pinGeometry } from "./models";
import { BAR, bowlShot, cameraPlan, DECK, pinPose, pinsetterAt, RETURN_AFTER, RETURN_ROLL, returnAt, waitSpot } from "./plan";
import { room } from "../stations";

type RollEvent = Extract<bowling.Event, { k: "roll" }>;

/** The rack's colours, in the rack's order; a bowler's ball is the seat's. */
export const BALL_KEYS = ["ballPurple", "ballBlue", "ballLime", "ballYellow", "ballLilac"] as const;

type Replay = { ev: RollEvent; roll: RollResult; start: number; settle: number; setterAt: number | null; called: boolean };

const m4 = new Matrix4();
const q = new Quaternion();
const v = new Vector3();
const axis = new Vector3();
const one = new Vector3(1, 1, 1);
const hidden = new Matrix4().makeScale(0, 0, 0);

function placePin(mesh: InstancedMesh, i: number, floor: number, pose: ReturnType<typeof pinPose> | null) {
  if (!pose) return mesh.setMatrixAt(i, hidden);
  axis.set(pose.axis[0], pose.axis[1], pose.axis[2]);
  q.setFromAxisAngle(axis, pose.angle);
  v.set(pose.pos[0], floor + pose.pos[1], pose.pos[2]);
  mesh.setMatrixAt(i, m4.compose(v, q, one));
}

/** Pins standing on their spots from a mask (on lane 1, or on the lane given). */
function rack(mesh: InstancedMesh, floor: number, standing: number, lift = 0, lane = room().bowling) {
  PIN_SPOTS.forEach(([x, y], i) => placePin(mesh, i, floor, standing & (1 << i) ? pinPose(x, y, 0, 0, 1, lane, lift) : null));
  mesh.instanceMatrix.needsUpdate = true;
}

/** Lane 2, beside the lane games use: it stands racked. */
const otherLane = () => ({ ...room().bowling, foul: room().bowling.other });

/** The ball's lane (x, y, roll) at `t` seconds into a roll, between frames. */
function ballAt(r: RollResult, t: number): [number, number, number] {
  const n = r.frames.length / r.stride;
  const f = Math.max(0, Math.min(n - 1, t * r.fps));
  const i = Math.floor(f);
  const j = Math.min(n - 1, i + 1);
  const k = f - i;
  const a = i * r.stride;
  const b = j * r.stride;
  return [r.frames[a] + (r.frames[b] - r.frames[a]) * k, r.frames[a + 1] + (r.frames[b + 1] - r.frames[a + 1]) * k, r.frames[a + 2] + (r.frames[b + 2] - r.frames[a + 2]) * k];
}

function Ticker({ step }: { step: MutableRefObject<() => boolean> }) {
  useFrame(() => {
    step.current();
  });
  return null;
}

export function BowlingLayer({ view, me, floor }: LayerProps) {
  const theme = useTheme();
  const local = useBowlingLocal();
  const g = (view?.game as BowlingView | null | undefined) ?? null;
  const playing = view?.phase === "playing" && !!g;
  const seat = mySeat(view, me);
  const inGame = seat >= 0 && (view?.phase === "playing" || view?.phase === "over");
  const myTurn = playing && seat >= 0 && g!.turn === seat && !g!.done;
  const bowler = playing && g ? view!.seats[g.turn] : null;
  const bowlerId = bowler?.kind === "person" ? bowler.id : null;

  const geo = useMemo(() => ({ pin: pinGeometry(), ball: ballGeometry(), holes: holesGeometry() }), []);
  const mats = useMemo(
    () => ({
      pin: new MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0 }),
      holes: new MeshStandardMaterial({ color: "#121116", roughness: 0.6 }),
      rolled: new MeshStandardMaterial({ roughness: 0.16, metalness: 0.05 }),
      ready: new MeshStandardMaterial({ roughness: 0.16, metalness: 0.05 }),
      back: new MeshStandardMaterial({ roughness: 0.16, metalness: 0.05 }),
      setter: new MeshStandardMaterial({ color: "#1c1b21", roughness: 0.7, metalness: 0.2 }),
    }),
    [],
  );
  useEffect(
    () => () => {
      Object.values(geo).forEach((x) => x.dispose());
      Object.values(mats).forEach((x) => x.dispose());
    },
    [geo, mats],
  );
  const colourOf = useMemo(() => {
    const p = paletteFor(theme);
    return (seatIndex: number) => p[BALL_KEYS[((seatIndex % BALL_KEYS.length) + BALL_KEYS.length) % BALL_KEYS.length]];
  }, [theme]);

  const pins = useRef<InstancedMesh>(null);
  const ball = useRef<Group>(null);
  const back = useRef<Group>(null);
  const bar = useRef<Mesh>(null);
  const deck = useRef<Mesh>(null);
  const replay = useRef<Replay | null>(null);
  const returning = useRef<{ start: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const step = useRef<() => boolean>(() => false);

  // The lane at rest: the pins the next ball faces.
  const standing = playing || view?.phase === "over" ? (g?.standing ?? FULL_RACK) : FULL_RACK;
  useEffect(() => {
    if (busy || !pins.current) return;
    rack(pins.current, floor, standing);
  }, [standing, busy, floor]);

  // Hold my keys and free the cursor while I am in a running game.
  useEffect(() => {
    if (!(playing && seat >= 0)) return;
    holdPlayer("bowling", true);
    releaseMouse(true);
    return () => holdPlayer("bowling", false);
  }, [playing, seat]);

  useEffect(() => () => void (inGame && setGameCamera(null)), [inGame]);

  useEffect(() => bowlingLocal.set({ busy }), [busy]);

  // The bowler up: their stand (mine from the HUD, others' from their live aim).
  const [othersStand, setOthersStand] = useState(0);
  useEffect(() => {
    if (!bowlerId) return;
    setOthersStand(aimOf("bowling", bowlerId)?.v[0] ?? 0);
    return onAim((st, who, a) => {
      if (st === "bowling" && who === bowlerId) setOthersStand(a[0]);
    });
  }, [bowlerId]);
  const stand = myTurn ? local.stand : othersStand;

  // On my turn, my body steps to the stand.
  useEffect(() => {
    if (!myTurn || busy) return;
    const [x, z] = bowlerSpot(stand);
    const [wx, wz] = localToWorld(x, z);
    playerControl.glide = { x: wx, z: wz, yaw: localYawToWorld(downYaw()), duration: 0.45 };
  }, [myTurn, busy, stand]);

  // My camera at rest: behind the bowler, past the side they do not stand on.
  const standNow = useRef(0);
  standNow.current = stand;
  useEffect(() => {
    if (!inGame) return;
    if (!busy) setGameCamera({ ...bowlShot(undefined, stand) });
  }, [inGame, busy, stand]);

  // While someone else bowls, my body waits beside the approach, out of the bowler's view.
  useEffect(() => {
    if (!playing || seat < 0 || myTurn || !g) return;
    const order = (seat - g.turn + g.players) % g.players - 1;
    const w = waitSpot(Math.max(0, order));
    const [wx, wz] = localToWorld(w.x, w.z);
    playerControl.glide = { x: wx, z: wz, yaw: localYawToWorld(w.yaw), duration: 0.8 };
  }, [playing, seat, myTurn, g?.turn]);

  // A new turn starts in the middle of the approach.
  useEffect(() => {
    if (myTurn) bowlingLocal.set({ stand: 0 });
  }, [myTurn, g?.frame, g?.ball]);

  // The frame loop, mounted only while something moves.
  step.current = () => {
    const now = performance.now();
    const b = room().bowling;
    let alive = false;
    const r = replay.current;
    const mesh = pins.current;
    if (r && mesh) {
      alive = true;
      const t = (now - r.start) / 1000;
      if (r.setterAt === null) {
        // The roll.
        const [bx, by, roll] = ballAt(r.roll, t);
        const grp = ball.current;
        if (grp) {
          grp.visible = by < LANE.length + 0.9;
          const [lx, lz] = laneToLocal(bx, by);
          grp.position.set(lx, floor + ballY(bx), lz);
          const [rx, rz] = rightOf();
          const d = b.down;
          // Rolling forward turns the ball about up x down (= -right); the hook leans the axis.
          axis.set(-rx + d.x * r.ev.input.curve * 0.45, 0, -rz + d.z * r.ev.input.curve * 0.45).normalize();
          grp.quaternion.setFromAxisAngle(axis, roll);
        }
        const n = r.roll.frames.length / r.roll.stride;
        const f = Math.min(n - 1, Math.floor(t * r.roll.fps));
        for (let i = 0; i < 10; i++) {
          if (!(r.ev.standingBefore & (1 << i))) {
            placePin(mesh, i, floor, null);
            continue;
          }
          const o = f * r.roll.stride + 3 + i * 3;
          placePin(mesh, i, floor, pinPose(r.roll.frames[o], r.roll.frames[o + 1], r.roll.frames[o + 2], r.roll.fallDir[i * 2], r.roll.fallDir[i * 2 + 1]));
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (inGame) {
          const plan = cameraPlan(t, (tt) => {
            const [x, y] = ballAt(r.roll, tt);
            return [x, y];
          }, r.settle);
          if (plan.shot) setGameCamera(plan.shot);
        }
        if (t >= r.settle) {
          r.setterAt = now;
          if (grp) grp.visible = false;
          if (!r.called && r.ev.callout) showCallout(r.ev.callout);
          r.called = true;
        }
      } else {
        // The pinsetter.
        const st = (now - r.setterAt) / 1000;
        if (inGame && st > 0.6) setGameCamera({ ...bowlShot(undefined, standNow.current) });
        const s = pinsetterAt(st, r.ev.reset);
        const last = (r.roll.frames.length / r.roll.stride - 1) * r.roll.stride;
        const sweptTo = s.barY + 0.14;
        for (let i = 0; i < 10; i++) {
          const before = (r.ev.standingBefore & (1 << i)) !== 0;
          const stays = (r.ev.standingAfter & (1 << i)) !== 0 && r.ev.reset === "standing";
          if (s.rack) {
            placePin(mesh, i, floor, pinPose(PIN_SPOTS[i][0], PIN_SPOTS[i][1], 0, 0, 1, b, s.held));
            continue;
          }
          if (stays) {
            placePin(mesh, i, floor, pinPose(PIN_SPOTS[i][0], PIN_SPOTS[i][1], 0, 0, 1, b, s.held));
            continue;
          }
          if (!before || s.clear >= 1) {
            placePin(mesh, i, floor, null);
            continue;
          }
          // Lying (or standing, on a full reset) where the roll left it, pushed ahead of the bar.
          const o = last + 3 + i * 3;
          const y = s.clear > 0 ? Math.max(r.roll.frames[o + 1], sweptTo) : r.roll.frames[o + 1];
          placePin(mesh, i, floor, y > LANE.length + 1.15 ? null : pinPose(r.roll.frames[o], y, r.roll.frames[o + 2], r.roll.fallDir[i * 2], r.roll.fallDir[i * 2 + 1]));
        }
        mesh.instanceMatrix.needsUpdate = true;
        const [bx, bz] = laneToLocal(0, s.barY);
        if (bar.current) {
          bar.current.visible = s.barY < BAR.restY - 0.01 || s.barH < BAR.restH - 0.01;
          bar.current.position.set(bx, floor + b.surfaceY + s.barH + BAR.height / 2, bz);
        }
        if (deck.current) {
          const [dx, dz] = laneToLocal(0, LANE.length + 0.4);
          deck.current.visible = s.deckH < DECK.up - 0.01;
          deck.current.position.set(dx, floor + b.surfaceY + s.deckH + 0.02, dz);
        }
        if (s.done) {
          replay.current = null;
          if (bar.current) bar.current.visible = false;
          if (deck.current) deck.current.visible = false;
          setBusy(false);
        }
      }
    }
    const ret = returning.current;
    const backGroup = back.current;
    if (ret && backGroup) {
      const t = (now - ret.start) / 1000;
      const p = returnAt(t);
      backGroup.visible = p !== null;
      if (p) {
        backGroup.position.set(p.pos[0], floor + p.pos[1], p.pos[2]);
        // Rolling toward its rest (+z here) turns it about +x.
        backGroup.rotation.set(p.turned, 0, 0);
        if (t < 0.35 + RETURN_ROLL) alive = true;
        else returning.current = null;
      } else alive = true;
    }
    if (!alive) setRunning(false);
    return alive;
  };

  // Each roll: replay it, then the pinsetter; the ball comes back up the return.
  useEffect(
    () =>
      onGameEvent("bowling", (ev: GameEvent) => {
        if (ev.k !== "roll") return;
        const e = ev as RollEvent;
        const roll = simulate(e.input, e.standingBefore, e.seed);
        const now = performance.now();
        const settle = (roll.frames.length / roll.stride - 1) / roll.fps;
        replay.current = { ev: e, roll, start: now, settle, setterAt: null, called: false };
        mats.rolled.color.copy(colourOf(e.seat));
        mats.back.color.copy(colourOf(e.seat));
        returning.current = { start: now + RETURN_AFTER * 1000 };
        if (back.current) back.current.visible = false;
        setBusy(true);
        setRunning(true);
      }),
    [mats, colourOf],
  );

  // The ready ball: the bowler up's colour, at their stand.
  useEffect(() => {
    if (playing && g) mats.ready.color.copy(colourOf(g.turn));
  }, [playing, g?.turn, mats, colourOf]);
  const ready = playing && !busy ? readySpot(stand) : null;
  const yaw = downYaw();
  const [barX, barZ] = laneToLocal(0, BAR.restY);
  const width = LANE.width + 2 * LANE.gutter;

  return (
    <group>
      <instancedMesh ref={pins} args={[geo.pin, mats.pin, 10]} castShadow frustumCulled={false} onUpdate={(m) => rack(m, floor, standing)} />
      <instancedMesh args={[geo.pin, mats.pin, 10]} castShadow frustumCulled={false} onUpdate={(m) => rack(m, floor, FULL_RACK, 0, otherLane())} />
      <group ref={ball} visible={false}>
        <mesh geometry={geo.ball} material={mats.rolled} castShadow />
        <mesh geometry={geo.holes} material={mats.holes} />
      </group>
      {ready && (
        <group position={[ready[0], floor + ballY(stand), ready[1]]} rotation-y={yaw}>
          <mesh geometry={geo.ball} material={mats.ready} castShadow />
          <mesh geometry={geo.holes} material={mats.holes} />
        </group>
      )}
      <group ref={back} visible={false}>
        <mesh geometry={geo.ball} material={mats.back} />
        <mesh geometry={geo.holes} material={mats.holes} />
      </group>
      <mesh ref={bar} visible={false} position={[barX, floor + BAR.restH, barZ]} rotation-y={yaw} material={mats.setter}>
        <boxGeometry args={[width, BAR.height, 0.03]} />
      </mesh>
      <mesh ref={deck} visible={false} rotation-y={yaw} material={mats.setter}>
        <boxGeometry args={[LANE.width, 0.04, 1.15]} />
      </mesh>
      {running && <Ticker step={step} />}
    </group>
  );
}
