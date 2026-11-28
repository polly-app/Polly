// The bowling lane's moving parts (games/bowling): the ten pins (one instanced mesh), the ball, the
// ball coming back up the return, the pinsetter's sweep bar and deck, the aim guide on the lane,
// and on my turn my own body: it stands at the address with the ball in its right hand, and on a
// throw walks the approach, swings, slides and lets the ball go at the foul line (delivery.ts).
//
// Each roll event is replayed here from the shared roll (`simulate` with the event's input,
// standing pins and seed, the same numbers the room scored), starting when the ball leaves the hand
// (`RELEASE_T` after the event), then the pinsetter clears the deck and the lane snaps to the
// room's `standingAfter`.
//
// Bowlers in the game get the lane camera: behind the bowler, after the ball to 60% of the lane,
// then on the pins until they settle. Watchers keep their own camera.

import { useFrame } from "@react-three/fiber";
import { type MutableRefObject, useEffect, useMemo, useRef, useState } from "react";
import { DoubleSide, type Group, type InstancedMesh, Matrix4, type Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Shape, ShapeGeometry, Vector3 } from "three";
import type { BowlingView, GameEvent } from "../../../shared/net";
import { FULL_RACK, LANE, PIN_SPOTS } from "../../../shared/net/games/bowling/lane";
import { countPins, type RollResult, simulate } from "../../../shared/net/games/bowling/sim";
import type { bowling } from "../../../shared/net/games";
import type { BowlPose } from "../../characters/pose";
import { releaseMouse } from "../../explore/input";
import { playerControl, playerPose } from "../../explore/Explorer";
import { floorY } from "../../interior/dimensions";
import { frameLot, localToWorld, localYawToWorld, worldToLocal } from "../../interior/hqFrame";
import { paletteFor } from "../../interior/palette";
import { setGameCamera } from "../gameCamera";
import { aimOf, mySeat, onAim, onGameEvent, showCallout } from "../gameStore";
import { holdPlayer } from "../seatPlayer";
import { GAME_FLOOR, room } from "../stations";
import type { LayerProps } from "../types";
import { playRoll } from "../sound";
import { ADDRESS, ADDRESS_Y, bodyX, DELIVERY_T, deliveryAt, RELEASE_T } from "./delivery";
import { ballY, downYaw, laneToLocal, readySpot, rightOf } from "./lane";
import { bowlingLocal, useBowlingLocal } from "./local";
import { ballGeometry, holesGeometry, pinGeometry } from "./models";
import { BAR, bowlShot, cameraPlan, DECK, pinPose, pinsetterAt, RETURN_AFTER, RETURN_ROLL, returnAt, waitSpot } from "./plan";

type RollEvent = Extract<bowling.Event, { k: "roll" }>;

/** The rack's colours, in the rack's order; a bowler's ball is the seat's. */
export const BALL_KEYS = ["ballPurple", "ballBlue", "ballLime", "ballYellow", "ballLilac"] as const;

/** A roll being shown: `start` is when its event came; the ball leaves the hand `RELEASE_T` later. */
type Replay = { ev: RollEvent; roll: RollResult; start: number; settle: number; setterAt: number | null; called: boolean; hit: boolean; mine: boolean };

/** My body on the approach: walking to the address, standing there, delivering, or walking back. */
type Body = { phase: "off" } | { phase: "toAddress"; until: number } | { phase: "address"; x: number } | { phase: "deliver"; start: number; x: number } | { phase: "back"; turnAt: number | null; from: number };

const m4 = new Matrix4();
const q = new Quaternion();
const v = new Vector3();
const axis = new Vector3();
const one = new Vector3(1, 1, 1);
const hidden = new Matrix4().makeScale(0, 0, 0);
const hand = new Vector3();

/** Chevrons on the lane for the aim guide. */
const GUIDE_N = 9;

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

/** The time the ball first meets a pin, or null. */
function hitTime(r: RollResult): number | null {
  const n = r.frames.length / r.stride;
  for (let f = 1; f < n; f++) {
    const o = f * r.stride;
    for (let i = 0; i < 10; i++) {
      const p = o + 3 + i * 3;
      const prev = (f - 1) * r.stride + 3 + i * 3;
      if (r.frames[p] !== r.frames[prev] || r.frames[p + 1] !== r.frames[prev + 1]) return f / r.fps;
    }
  }
  return null;
}

/** A flat chevron pointing +z, about 12 cm long. */
function chevronGeometry() {
  const s = new Shape();
  s.moveTo(-0.05, -0.04);
  s.lineTo(0, 0.05);
  s.lineTo(0.05, -0.04);
  s.lineTo(0.035, -0.055);
  s.lineTo(0, 0.02);
  s.lineTo(-0.035, -0.055);
  s.closePath();
  return new ShapeGeometry(s).rotateX(-Math.PI / 2);
}

function Ticker({ step }: { step: MutableRefObject<() => void> }) {
  useFrame(() => step.current());
  return null;
}

/** Dev only: `__bowling.freeze = t` holds my delivery at `t` seconds (`roll` the roll), to look at it. */
const debug: { freeze: number | null; roll: number | null } = { freeze: null, roll: null };
if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { __bowling?: unknown }).__bowling = debug;

const groundY = () => floorY(GAME_FLOOR, frameLot().baseY) + room().bowling.surfaceY;

export function BowlingLayer({ view, me, floor }: LayerProps) {
  const local = useBowlingLocal();
  const g = (view?.game as BowlingView | null | undefined) ?? null;
  const playing = view?.phase === "playing" && !!g;
  const seat = mySeat(view, me);
  const inGame = seat >= 0 && (view?.phase === "playing" || view?.phase === "over");
  const myTurn = playing && seat >= 0 && g!.turn === seat && !g!.done;
  const bowler = playing && g ? view!.seats[g.turn] : null;
  const bowlerId = bowler?.kind === "person" ? bowler.id : null;
  const mine = useRef({ myTurn, inGame, playing });
  mine.current = { myTurn, inGame, playing };

  const geo = useMemo(() => ({ pin: pinGeometry(), ball: ballGeometry(), holes: holesGeometry(), chevron: chevronGeometry() }), []);
  const mats = useMemo(
    () => ({
      pin: new MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0 }),
      holes: new MeshStandardMaterial({ color: "#121116", roughness: 0.6 }),
      rolled: new MeshStandardMaterial({ roughness: 0.14, metalness: 0.08 }),
      ready: new MeshStandardMaterial({ roughness: 0.14, metalness: 0.08 }),
      back: new MeshStandardMaterial({ roughness: 0.14, metalness: 0.08 }),
      setter: new MeshStandardMaterial({ color: "#1c1b21", roughness: 0.7, metalness: 0.2 }),
      guide: new MeshBasicMaterial({ color: "#6d5efc", transparent: true, opacity: 0.6, depthWrite: false, side: DoubleSide, toneMapped: false }),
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
    const p = paletteFor();
    return (seatIndex: number) => p[BALL_KEYS[((seatIndex % BALL_KEYS.length) + BALL_KEYS.length) % BALL_KEYS.length]];
  }, []);

  const root = useRef<Group>(null);
  const pins = useRef<InstancedMesh>(null);
  const ball = useRef<Group>(null);
  const back = useRef<Group>(null);
  const bar = useRef<Mesh>(null);
  const deck = useRef<Mesh>(null);
  const guide = useRef<InstancedMesh>(null);
  const replay = useRef<Replay | null>(null);
  const returning = useRef<{ start: number } | null>(null);
  const body = useRef<Body>({ phase: "off" });
  const [busy, setBusy] = useState(false);
  const step = useRef<() => void>(() => undefined);

  // The pose my body takes on the approach; the ball follows its right hand.
  const pose = useMemo<BowlPose>(() => ({ ...ADDRESS, hand: new Vector3(), onPosed: null }), []);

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

  // Out of the game: the camera and my body are mine again.
  useEffect(() => {
    if (inGame) return;
    if (body.current.phase !== "off") {
      if (playerControl.puppet?.bowl === pose) playerControl.puppet = null;
      body.current = { phase: "off" };
    }
  }, [inGame, pose]);
  useEffect(() => () => void (inGame && setGameCamera(null)), [inGame]);
  useEffect(
    () => () => {
      if (playerControl.puppet?.bowl === pose) playerControl.puppet = null;
    },
    [pose],
  );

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
  // With my phone connected, my stand comes from the phone like anyone else's (its aim comes back to me).
  const padMine = !!view?.pads.includes(me);
  const stand = myTurn && !padMine ? local.stand : othersStand;
  const standNow = useRef(0);
  standNow.current = stand;

  // A new turn starts in the middle of the approach.
  useEffect(() => {
    if (myTurn) bowlingLocal.set({ stand: 0 });
  }, [myTurn, g?.frame, g?.ball]);

  // My turn: walk to the address (unless I am already there or still delivering).
  useEffect(() => {
    if (!myTurn) return;
    const b = body.current;
    if (b.phase === "address" || b.phase === "deliver" || b.phase === "back" || b.phase === "toAddress") return;
    const [x, z] = laneToLocal(bodyX(bowlingLocal.get().stand), ADDRESS_Y);
    const [wx, wz] = localToWorld(x, z);
    playerControl.glide = { x: wx, z: wz, yaw: localYawToWorld(downYaw()), duration: 0.8 };
    body.current = { phase: "toAddress", until: performance.now() + 850 };
  }, [myTurn]);

  // While someone else bowls, my body waits beside the approach, out of the bowler's view.
  useEffect(() => {
    if (!playing || seat < 0 || myTurn || !g) return;
    if (body.current.phase === "deliver") return;
    if (playerControl.puppet?.bowl === pose) playerControl.puppet = null;
    body.current = { phase: "off" };
    const order = ((seat - g.turn + g.players) % g.players) - 1;
    const w = waitSpot(Math.max(0, order));
    const [wx, wz] = localToWorld(w.x, w.z);
    playerControl.glide = { x: wx, z: wz, yaw: localYawToWorld(w.yaw), duration: 0.8 };
  }, [playing, seat, myTurn, g?.turn, pose]);

  // The ball follows my hand while I hold it.
  const holding = useRef(false);
  useEffect(() => {
    pose.onPosed = () => {
      const grp = ball.current;
      const r = root.current;
      if (!grp || !r || !holding.current) return;
      hand.copy(pose.hand);
      // From the wrist to the middle of the palm, under the hand.
      hand.y -= 0.075;
      r.worldToLocal(hand);
      grp.position.copy(hand);
      grp.visible = true;
    };
    return () => {
      pose.onPosed = null;
    };
  }, [pose]);

  const puppetAt = (x: number, y: number, yaw: number, clip: "walk" | "idle", speed: number) => {
    const [lx, lz] = laneToLocal(x, y);
    const [wx, wz] = localToWorld(lx, lz);
    playerControl.puppet = { x: wx, z: wz, yaw: localYawToWorld(yaw), y: groundY(), clip, speed, bowl: pose };
  };

  // Every frame while I am in the game, or a roll, the pinsetter or the return plays.
  step.current = () => {
    const now = performance.now();
    const b = room().bowling;
    const { myTurn: turnNow, inGame: inGameNow } = mine.current;
    const r = replay.current;

    // --- my body ---------------------------------------------------------------------------------
    const bd = body.current;
    const yawDown = downYaw();
    if (bd.phase === "toAddress" && now >= bd.until && playerControl.glide === null) {
      body.current = { phase: "address", x: bodyX(standNow.current) };
    }
    if (bd.phase === "address") {
      if (!turnNow) {
        if (playerControl.puppet?.bowl === pose) playerControl.puppet = null;
        body.current = { phase: "off" };
      } else {
        // Side-step toward the chosen line.
        const want = bodyX(standNow.current);
        bd.x += (want - bd.x) * Math.min(1, 0.2);
        Object.assign(pose, ADDRESS);
        holding.current = !busyRef.current;
        puppetAt(bd.x, ADDRESS_Y, yawDown, Math.abs(want - bd.x) > 0.01 ? "walk" : "idle", Math.abs(want - bd.x) > 0.01 ? 0.8 : 0);
      }
    } else if (bd.phase === "deliver") {
      const t = debug.freeze ?? (now - bd.start) / 1000;
      const f = deliveryAt(t);
      Object.assign(pose, { arm: f.arm, elbow: f.elbow, lunge: f.lunge, lean: f.lean });
      holding.current = f.holding;
      puppetAt(bd.x, f.y, yawDown, f.clip, f.speed);
      if (t >= DELIVERY_T) {
        // Back up the approach for the next ball, or off to wait.
        playerControl.puppet = null;
        holding.current = false;
        if (turnNow) {
          const [x, z] = laneToLocal(bodyX(standNow.current), ADDRESS_Y);
          const [wx, wz] = localToWorld(x, z);
          playerControl.walk = { points: [{ x: wx, z: wz }], speed: 1.7 };
          body.current = { phase: "back", turnAt: null, from: 0 };
        } else body.current = { phase: "off" };
      }
    } else if (bd.phase === "back") {
      if (!turnNow) body.current = { phase: "off" };
      else if (playerControl.walk === null) {
        // Turn round to face the pins, then stand at the address.
        if (bd.turnAt === null) {
          bd.turnAt = now;
          const [lx] = worldToLocal(playerPose.x, playerPose.z);
          bd.from = lx;
        }
        const u = Math.min(1, (now - bd.turnAt) / 350);
        const yaw = yawDown + Math.PI * (1 - u);
        Object.assign(pose, { ...ADDRESS, arm: ADDRESS.arm * u, elbow: ADDRESS.elbow * u });
        holding.current = false;
        puppetAt(bodyX(standNow.current), ADDRESS_Y, yaw, "idle", 0);
        if (u >= 1) body.current = { phase: "address", x: bodyX(standNow.current) };
      }
    }

    // --- the roll ------------------------------------------------------------------------------
    const mesh = pins.current;
    if (r && mesh) {
      const t = (debug.roll ?? (now - r.start) / 1000) - RELEASE_T;
      if (r.setterAt === null) {
        const grp = ball.current;
        if (t < 0) {
          // Still in the hand (mine: placed by the pose; others': the ready ball shows).
          rack(mesh, floor, r.ev.standingBefore);
          if (grp && !r.mine) grp.visible = false;
        } else {
          if (!r.hit) {
            r.hit = true;
            playRoll(r.roll, hitTime(r.roll), countPins(r.ev.downMask));
          }
          const [bx, by, roll] = ballAt(r.roll, t);
          if (grp) {
            grp.visible = by < LANE.length + 0.9;
            const [lx, lz] = laneToLocal(bx, by);
            // Let go from the hand: a short drop onto the lane.
            const drop = r.mine ? Math.max(0, 1 - t / 0.14) : 0;
            const yLane = floor + ballY(bx);
            if (drop > 0 && !holding.current) grp.position.set(lx + (grp.position.x - lx) * drop * 0.5, yLane + (grp.position.y - yLane) * drop, lz + (grp.position.z - lz) * drop * 0.5);
            else grp.position.set(lx, yLane, lz);
            const [rx, rz] = rightOf();
            const d = b.down;
            // Rolling forward turns the ball about up x down (= -right); the hook leans the axis.
            axis.set(-rx + d.x * r.ev.input.curve * 0.45, 0, -rz + d.z * r.ev.input.curve * 0.45).normalize();
            grp.quaternion.setFromAxisAngle(axis, roll);
          }
          const n = r.roll.frames.length / r.roll.stride;
          const fr = Math.min(n - 1, Math.floor(t * r.roll.fps));
          for (let i = 0; i < 10; i++) {
            if (!(r.ev.standingBefore & (1 << i))) {
              placePin(mesh, i, floor, null);
              continue;
            }
            const o = fr * r.roll.stride + 3 + i * 3;
            placePin(mesh, i, floor, pinPose(r.roll.frames[o], r.roll.frames[o + 1], r.roll.frames[o + 2], r.roll.fallDir[i * 2], r.roll.fallDir[i * 2 + 1]));
          }
          mesh.instanceMatrix.needsUpdate = true;
          if (inGameNow) {
            const plan = cameraPlan(
              t,
              (tt) => {
                const [x, y] = ballAt(r.roll, tt);
                return [x, y];
              },
              r.settle,
            );
            if (plan.shot) setGameCamera(plan.shot);
          }
          if (t >= r.settle) {
            r.setterAt = now;
            if (grp) grp.visible = false;
            if (!r.called) {
              r.called = true;
              const down = countPins(r.ev.downMask);
              bowlingLocal.set({ held: null, result: { down, standing: r.ev.standingAfter, callout: r.ev.callout, id: now } });
              if (!inGameNow && r.ev.callout) showCallout(r.ev.callout);
            }
          }
        }
      } else {
        // The pinsetter.
        const st = (now - r.setterAt) / 1000;
        if (inGameNow && st > 0.6) setGameCamera({ ...bowlShot(undefined, standNow.current) });
        const s = pinsetterAt(st, r.ev.reset);
        const last = (r.roll.frames.length / r.roll.stride - 1) * r.roll.stride;
        const sweptTo = s.barY + 0.14;
        for (let i = 0; i < 10; i++) {
          const before = (r.ev.standingBefore & (1 << i)) !== 0;
          const stays = (r.ev.standingAfter & (1 << i)) !== 0 && r.ev.reset === "standing";
          if (s.rack || stays) {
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
    } else if (!r && inGameNow) {
      // At rest: behind the bowler.
      setGameCamera({ ...bowlShot(undefined, standNow.current) });
    }

    // --- the ball coming back ------------------------------------------------------------------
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
        if (t >= 0.35 + RETURN_ROLL) returning.current = null;
      }
    }

    // --- the aim guide -------------------------------------------------------------------------
    const gm = guide.current;
    if (gm) {
      const show = turnNow && !busyRef.current && body.current.phase === "address";
      gm.visible = show;
      if (show) {
        const pv = bowlingLocal.get().preview;
        const aim = pv?.aim ?? 0;
        const s0 = standNow.current;
        mats.guide.opacity = pv ? 0.95 : 0.6;
        for (let i = 0; i < GUIDE_N; i++) {
          const y = 0.9 + i * 0.75;
          // The guide shows the line the ball starts on (the hook comes late, near the pins).
          const x = s0 + aim * y * (12 / LANE.length);
          const [lx, lz] = laneToLocal(x, y);
          const [nx, nz] = laneToLocal(x + aim * (12 / LANE.length), y + 1);
          q.setFromAxisAngle(axis.set(0, 1, 0), Math.atan2(nx - lx, nz - lz));
          v.set(lx, floor + b.surfaceY + 0.004, lz);
          const sc = 1 - i * 0.05;
          gm.setMatrixAt(i, m4.compose(v, q, axis.set(sc, 1, sc)));
        }
        gm.instanceMatrix.needsUpdate = true;
      }
    }
  };

  const busyRef = useRef(false);
  busyRef.current = busy;

  // Each roll: the delivery, the roll from the release, then the pinsetter; the ball comes back.
  useEffect(
    () =>
      onGameEvent("bowling", (ev: GameEvent) => {
        if (ev.k !== "roll") return;
        const e = ev as RollEvent;
        const roll = simulate(e.input, e.standingBefore, e.seed);
        const now = performance.now();
        const settle = (roll.frames.length / roll.stride - 1) / roll.fps;
        const isMe = mine.current.inGame && e.seat === seat;
        replay.current = { ev: e, roll, start: now, settle, setterAt: null, called: false, hit: false, mine: isMe };
        mats.rolled.color.copy(colourOf(e.seat));
        mats.back.color.copy(colourOf(e.seat));
        returning.current = { start: now + (RELEASE_T + RETURN_AFTER) * 1000 };
        if (back.current) back.current.visible = false;
        // The HUD keeps the game as it was until the pins settle (the new view may already be in).
        const cur = lastG.current;
        const before = cur && cur.frame === e.frame && cur.ball === e.ball && cur.turn === e.seat ? cur : heldView.current;
        bowlingLocal.set({ held: before, preview: null, result: null });
        if (isMe) {
          playerControl.walk = null;
          playerControl.glide = null;
          body.current = { phase: "deliver", start: now, x: bodyX(e.input.stand) };
        }
        setBusy(true);
      }),
    [mats, colourOf, seat],
  );

  // The game as it stood before the latest change (for `held`).
  const heldView = useRef<BowlingView | null>(null);
  const lastG = useRef<BowlingView | null>(null);
  useEffect(() => {
    heldView.current = lastG.current;
    lastG.current = g;
  }, [g]);

  // The ready ball (others on the approach): the bowler up's colour, at their stand.
  useEffect(() => {
    if (playing && g) {
      mats.ready.color.copy(colourOf(g.turn));
      if (myTurn) mats.rolled.color.copy(colourOf(g.turn));
    }
  }, [playing, myTurn, g?.turn, mats, colourOf]);
  const ready = playing && !busy && !myTurn ? readySpot(stand) : null;
  const yaw = downYaw();
  const [barX, barZ] = laneToLocal(0, BAR.restY);
  const width = LANE.width + 2 * LANE.gutter;
  const ticking = (inGame && playing) || busy || replay.current !== null || returning.current !== null || body.current.phase !== "off";

  return (
    <group ref={root}>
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
      <instancedMesh ref={guide} args={[geo.chevron, mats.guide, GUIDE_N]} visible={false} frustumCulled={false} renderOrder={2} />
      <mesh ref={bar} visible={false} position={[barX, floor + BAR.restH, barZ]} rotation-y={yaw} material={mats.setter}>
        <boxGeometry args={[width, BAR.height, 0.03]} />
      </mesh>
      <mesh ref={deck} visible={false} rotation-y={yaw} material={mats.setter}>
        <boxGeometry args={[LANE.width, 0.04, 1.15]} />
      </mesh>
      {ticking && <Ticker step={step} />}
    </group>
  );
}
