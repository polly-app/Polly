// Darts in the world (spec game-room-play, C2): the darts in the board and in the air (one instanced
// mesh), the thrower's aim cross on the board's face, and, while I play, the camera behind the oche
// and my body at the line on my turn.
//
// Per-frame work only while a dart flies, wobbles, drops or is pulled (the ticker is mounted just
// then). The aim cross is moved straight from the aim listeners, with no per-frame loop.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { DoubleSide, type InstancedMesh, Matrix4, type Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, RingGeometry, Vector3 } from "three";
import type { DartsView } from "../../../shared/net";
import { brand } from "../../../shared/brand";
import { playerControl } from "../../explore/Explorer";
import { localToWorld, localYawToWorld } from "../../interior/hqFrame";
import { setGameCamera } from "../gameCamera";
import { aimOf, onAim, onGameEvent, showCallout } from "../gameStore";
import { holdPlayer } from "../seatPlayer";
import { onGameFloorNow, room } from "../stations";
import type { LayerProps } from "../types";
import { myAim, onAimLocal, view3d } from "./aim";
import { dartGeometry } from "./dartModel";
import { boardToLocal, drops, FLIGHT_S, ochePoint, throwSpot, type V3 } from "./flight";
import { dartsLocal } from "./local";
import { playDart } from "../sound";
import { DartRack, MAX_DARTS } from "./rack";

const Z = new Vector3(0, 0, 1);
const m4 = new Matrix4();
const q = new Quaternion();
const v = new Vector3();
const p = new Vector3();
const s = new Vector3();

/** Whose throw it is (a person id), or null. */
export function throwerOf(view: LayerProps["view"]): string | null {
  const g = view?.game as DartsView | null | undefined;
  if (!view || view.phase !== "playing" || !g || g.winner !== null) return null;
  const seat = view.seats[g.turn];
  return seat?.kind === "person" ? seat.id : null;
}

function HeldTicker({ step }: { step: () => void }) {
  useFrame(() => step());
  return null;
}

function Ticker({ rack, draw, done }: { rack: DartRack; draw: () => void; done: () => void }) {
  useFrame((_, dt) => {
    const busy = rack.step(Math.min(dt, 0.05));
    draw();
    if (!busy) done();
  });
  return null;
}

export function DartsLayer({ view, me, floor }: LayerProps) {
  const d = room().darts;
  const camera = useThree((x) => x.camera);
  const canvas = useThree((x) => x.gl.domElement);
  useEffect(() => {
    view3d.camera = camera;
    view3d.canvas = canvas;
  }, [camera, canvas]);

  // --- the darts ------------------------------------------------------------------------------
  const rack = useMemo(() => new DartRack(), []);
  const heldOn = useRef(false);
  const heldAt = useMemo(() => new Vector3(), []);
  const hideHeldUntil = useRef(0);
  const mesh = useRef<InstancedMesh>(null);
  const [moving, setMoving] = useState(false);
  const material = useMemo(() => new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35, side: DoubleSide }), []);
  useEffect(() => () => material.dispose(), [material]);

  const draw = () => {
    const m = mesh.current;
    if (!m) return;
    const poses = rack.poses(d);
    poses.forEach((x, i) => {
      v.set(x.tail[0], x.tail[1], x.tail[2]);
      q.setFromUnitVectors(Z, v);
      p.set(x.p[0], x.p[1], x.p[2]);
      s.setScalar(Math.max(0.0001, x.scale));
      m.setMatrixAt(i, m4.compose(p, q, s));
    });
    m.count = poses.length;
    m.instanceMatrix.needsUpdate = true;
  };

  const game = view?.game as DartsView | null | undefined;
  const latest = useRef(view);
  latest.current = view;

  useEffect(
    () =>
      onGameEvent("darts", (ev) => {
        if (ev.k !== "dart") return;
        const ends = ev.win || ev.bust || ev.next !== ev.seat;
        // My dart leaves from where I held it in view; others' from the thrower's hand.
        const mineNow = heldOn.current;
        rack.throwTo(ev.at, ends, mineNow ? ([heldAt.x, heldAt.y, heldAt.z] as V3) : undefined);
        if (mineNow) hideHeldUntil.current = performance.now() + 650;
        setMoving(true);
        draw();
        if (!onGameFloorNow()) return;
        // When it lands: the thud and what it scored.
        const id = performance.now();
        if (!mineNow) dartsLocal.set({ feel: null });
        setTimeout(() => {
          playDart(!drops(ev.at));
          dartsLocal.set({ landed: { label: ev.label, points: ev.points, bust: ev.bust, win: ev.win, id } });
        }, FLIGHT_S * 1000);
        // Quiet callouts: a bust, a maximum, a checkout.
        const g = latest.current?.game as DartsView | null | undefined;
        const turn = (g?.darts ?? []).reduce((n, x) => n + x.points, 0) + ev.points;
        if (!ev.win && !ev.bust && ev.next !== ev.seat && turn === 180) setTimeout(() => showCallout("180"), FLIGHT_S * 1000 + 300);
      }),
    [rack],
  );

  // A reload or a late join: the turn's darts are already in the board.
  const dartsKey = view?.phase === "playing" ? JSON.stringify(game?.darts.map((x) => x.at) ?? []) : "";
  useEffect(() => {
    if (moving) return;
    const ats = view?.phase === "playing" ? (game?.darts.map((x) => x.at) ?? []) : [];
    if (ats.length !== rack.slots.length || ats.some((a, i) => a[0] !== rack.slots[i].at[0] || a[1] !== rack.slots[i].at[1])) {
      rack.settle(ats);
      draw();
    }
  }, [dartsKey, moving]);

  // --- the aim cross ----------------------------------------------------------------------------
  const cross = useRef<Mesh>(null);
  const crossGeo = useMemo(() => new RingGeometry(0.009, 0.0125, 28), []);
  const crossMat = useMemo(() => new MeshBasicMaterial({ color: brand.purple, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), []);
  useEffect(
    () => () => {
      crossGeo.dispose();
      crossMat.dispose();
    },
    [crossGeo, crossMat],
  );
  const thrower = throwerOf(view);
  const padMine = !!view?.pads.includes(me);
  const mouseAim = thrower === me && !padMine;
  useEffect(() => {
    const c = cross.current;
    if (!c) return;
    const put = (a: [number, number] | null) => {
      if (!a) {
        c.visible = false;
        return;
      }
      const [x, y, z] = boardToLocal(d.board, a, 0.006);
      c.position.set(x, y, z);
      c.visible = true;
    };
    if (!thrower) {
      c.visible = false;
      return;
    }
    if (mouseAim) {
      put(myAim());
      return onAimLocal(put);
    }
    put(aimOf("darts", thrower)?.v ?? null);
    return onAim((st, who, a) => {
      if (st === "darts" && who === thrower) put(a);
    });
  }, [thrower, mouseAim, d.board]);

  // --- my camera and body -----------------------------------------------------------------------
  const seat = view ? view.seats.findIndex((x) => x.kind === "person" && x.id === me) : -1;
  const playing = view?.phase === "playing" && seat >= 0;
  const myTurn = playing && thrower === me;
  useEffect(() => {
    if (!playing) return;
    holdPlayer("darts", true);
    return () => {
      holdPlayer("darts", false);
      setGameCamera(null);
    };
  }, [playing]);
  useEffect(() => {
    if (!playing) return;
    const o = d.oche;
    if (myTurn) {
      const [bx, bz] = ochePoint(o, -0.1, 0.62);
      setGameCamera({ key: "darts:throw", pos: [bx, 1.66, bz], look: [d.board.x, d.board.y, d.board.z], fov: 30 });
    } else {
      const [cx, cz] = ochePoint(o, 1.15, 2.3);
      setGameCamera({ key: "darts:watch", pos: [cx, 1.9, cz], look: [(d.board.x + o.x) / 2, 1.35, (d.board.z + o.z) / 2] });
    }
    // My body: up to the line on my turn, aside while the others throw.
    const [x, z] = myTurn ? throwSpot(o) : ochePoint(o, 0.85 + 0.5 * seat, 0.9);
    const [wx, wz] = localToWorld(x, z);
    playerControl.glide = { x: wx, z: wz, yaw: localYawToWorld(o.yaw), duration: 0.7 };
  }, [playing, myTurn, seat, d]);

  // --- the dart in my hand: in view at the bottom right, drawn back as I pull -----------------------
  const held = useRef<Mesh>(null);
  const showHeld = myTurn && mouseAim;
  heldOn.current = showHeld;
  const stepHeld = () => {
    const m = held.current;
    if (!m) return;
    const o = d.oche;
    const [cx, cz] = ochePoint(o, -0.1, 0.62);
    const cam = new Vector3(cx, 1.66, cz);
    const target = new Vector3(...boardToLocal(d.board, myAim() ?? [0, 0]));
    const fwd = target.clone().sub(cam).normalize();
    const right = new Vector3(-fwd.z, 0, fwd.x).normalize();
    const pull = dartsLocal.get().pull;
    heldAt.copy(cam).addScaledVector(fwd, 0.5 - 0.09 * pull).addScaledVector(right, 0.05).add(new Vector3(0, -0.06 - 0.02 * pull, 0));
    const tail = heldAt.clone().sub(target).normalize();
    tail.y += 0.12 + 0.1 * pull;
    m.quaternion.setFromUnitVectors(Z, tail.normalize());
    m.position.copy(heldAt);
    m.scale.setScalar(0.7);
    m.visible = performance.now() >= hideHeldUntil.current;
  };

  const geometry = useMemo(() => dartGeometry(), []);
  return (
    <group position-y={floor}>
      <instancedMesh ref={mesh} args={[geometry, material, MAX_DARTS]} count={0} frustumCulled={false} castShadow={false} />
      <mesh ref={held} geometry={geometry} material={material} visible={false} frustumCulled={false} renderOrder={3} />
      {showHeld && <HeldTicker step={stepHeld} />}
      <mesh ref={cross} geometry={crossGeo} material={crossMat} rotation-y={d.board.yaw} visible={false} renderOrder={2} />
      {moving && <Ticker rack={rack} draw={draw} done={() => setMoving(false)} />}
    </group>
  );
}
