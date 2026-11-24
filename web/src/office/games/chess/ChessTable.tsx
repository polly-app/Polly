// One chess table's play (spec game-room-play, C1): picking and moving pieces, the soft rings on
// legal squares, the last move's tint, and the seated camera.
//
// - Picking: while I sit at the table and it is my move, a ray onto the board's plane gives the
//   square. Click a piece then a square, or drag it there. A pawn reaching the last rank asks for
//   its piece in the HUD (`promote`).
// - Rings: instanced flat quads with a ring texture on each legal target; the last move's two
//   squares and the picked one tinted under them. Drawn only while the table has a game.
// - Camera: seated, above and behind my side of the board; watchers keep their own camera.

import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CanvasTexture, type Group, type InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from "three";
import type { ChessView, StationView } from "../../../shared/net";
import { setGameCamera } from "../gameCamera";
import { me, mySeat, sendGame } from "../gameStore";
import { type Colour, placements, pointSquare, squarePoint, targetsFrom } from "./boardMath";
import { boardOf, seatShot } from "./tableMath";

export { seatShot };
import { chessLocal, type ChessStation, useChessLocal } from "./chessStore";

const TINT_LAST = "#e8c35a";
const TINT_PICK = "#8b7dff";

let ringTex: CanvasTexture | null = null;
/** A soft ring on a transparent square, drawn once. */
function ringTexture(): CanvasTexture {
  if (ringTex) return ringTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.strokeStyle = "rgba(91,75,255,0.9)";
  ctx.lineWidth = 9;
  ctx.shadowColor = "rgba(91,75,255,0.6)";
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(64, 64, 38, 0, Math.PI * 2);
  ctx.stroke();
  ringTex = new CanvasTexture(c);
  ringTex.colorSpace = SRGBColorSpace;
  return ringTex;
}

/** "<seat key>|<phase>" of my body (seatPlayer.ts, loaded with the world: it brings the Explorer). */
function useSeatPhase(): string {
  const [v, setV] = useState("|off");
  useEffect(() => {
    let live = true;
    let off = () => {};
    void import("../seatPlayer").then((m) => {
      if (!live) return;
      const read = () => {
        const s = m.seatState();
        setV(`${s.key ?? ""}|${s.phase}`);
      };
      read();
      off = m.onSeatChange(read);
    });
    return () => {
      live = false;
      off();
    };
  }, []);
  return v;
}

/** Sends my move, or asks for the promotion piece first. */
export function tryMove(st: ChessStation, uci: readonly string[], from: string, to: string): boolean {
  const t = targetsFrom(uci, from).find((x) => x.to === to);
  if (!t) return false;
  if (t.promotes) chessLocal.set(st, { promote: { from, to }, picked: null });
  else {
    sendGame({ t: "g-act", st, a: { k: "move", uci: `${from}${to}` } });
    chessLocal.set(st, { picked: null });
  }
  return true;
}

const tmp = { m: new Matrix4(), q: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2), p: new Vector3(), s: new Vector3(1, 1, 1), v: new Vector3() };

export function ChessTable({ st, view, floor }: { st: ChessStation; view: StationView | null; floor: number }) {
  const id = me();
  const b = boardOf(st);
  const seat = mySeat(view, id);
  const side: Colour | null = seat === 0 ? "w" : seat === 1 ? "b" : null;
  const g = (view?.game ?? null) as ChessView | null;
  const local = useChessLocal(st);
  const seatPhase = useSeatPhase();
  const seated = side !== null && seatPhase.startsWith(`${st}:`) && (seatPhase.endsWith("|seated") || seatPhase.endsWith("|sit"));
  const myTurn = !!g && view?.phase === "playing" && !g.result && g.turn === side;

  // Camera: seated at this table, in its lobby, game or finished game.
  useEffect(() => {
    if (!seated || !side) return;
    setGameCamera(seatShot(st, side));
    return () => setGameCamera(null);
  }, [seated, side, st]);

  // Not my move any more: drop what I picked.
  useEffect(() => {
    if (!myTurn && (local.picked || local.promote)) chessLocal.set(st, { picked: null, promote: null });
  }, [myTurn, local.picked, local.promote, st]);

  const targets = useMemo(() => (myTurn && local.picked && g ? targetsFrom(g.uci, local.picked).map((t) => t.to) : []), [myTurn, local.picked, g]);
  const root = useRef<Group>(null);
  const drag = useRef<string | null>(null);

  const squareAt = (e: ThreeEvent<PointerEvent>): string | null => {
    const r = root.current;
    if (!r) return null;
    r.worldToLocal(tmp.v.copy(e.point));
    return pointSquare(b, tmp.v.x, tmp.v.z);
  };
  const mine = (sq: string): boolean => !!g && placements(g.fen).some((p) => p.square === sq && p.colour === side);

  const down = (e: ThreeEvent<PointerEvent>) => {
    if (!myTurn || !g) return;
    e.stopPropagation();
    const sq = squareAt(e);
    if (!sq) return;
    if (local.picked && local.picked !== sq && tryMove(st, g.uci, local.picked, sq)) return;
    if (mine(sq)) {
      chessLocal.set(st, { picked: sq });
      drag.current = sq;
    } else chessLocal.set(st, { picked: null });
  };
  const up = (e: ThreeEvent<PointerEvent>) => {
    const from = drag.current;
    drag.current = null;
    if (!myTurn || !g || !from) return;
    e.stopPropagation();
    const sq = squareAt(e);
    if (sq && sq !== from) tryMove(st, g.uci, from, sq);
  };

  // Rings and tints.
  const plane = useMemo(() => new PlaneGeometry(1, 1), []);
  const ringMat = useMemo(() => new MeshBasicMaterial({ map: ringTexture(), transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 }), []);
  const lastMat = useMemo(() => new MeshBasicMaterial({ color: TINT_LAST, transparent: true, opacity: 0.38, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3 }), []);
  const pickMat = useMemo(() => new MeshBasicMaterial({ color: TINT_PICK, transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3 }), []);
  const rings = useRef<InstancedMesh>(null);
  const tints = useRef<InstancedMesh>(null);
  useEffect(
    () => () => {
      plane.dispose();
      ringMat.dispose();
      lastMat.dispose();
      pickMat.dispose();
    },
    [plane, ringMat, lastMat, pickMat],
  );

  const lastSquares = g?.last ?? null;
  useLayoutEffect(() => {
    const put = (mesh: InstancedMesh | null, squares: string[], size: number) => {
      if (!mesh) return;
      squares.forEach((sq, i) => {
        const [x, z] = squarePoint(b, sq);
        tmp.p.set(x, b.y + 0.0015, z);
        tmp.s.set(size, size, 1);
        tmp.m.compose(tmp.p, tmp.q, tmp.s);
        mesh.setMatrixAt(i, tmp.m);
      });
      mesh.count = squares.length;
      mesh.instanceMatrix.needsUpdate = true;
    };
    put(rings.current, targets, b.square * 0.92);
    put(tints.current, lastSquares ? [lastSquares[0], lastSquares[1]] : [], b.square);
  }, [targets, lastSquares, b]);

  const hasGame = !!g && view?.phase !== "idle";
  const pickedAt = local.picked && myTurn ? squarePoint(b, local.picked) : null;
  return (
    <group ref={root}>
      <group position-y={floor}>
        {hasGame && <instancedMesh ref={tints} args={[plane, lastMat, 2]} frustumCulled={false} renderOrder={1} />}
        {hasGame && <instancedMesh ref={rings} args={[plane, ringMat, 32]} frustumCulled={false} renderOrder={2} />}
        {pickedAt && <mesh geometry={plane} material={pickMat} position={[pickedAt[0], b.y + 0.0016, pickedAt[1]]} rotation-x={-Math.PI / 2} scale={[b.square, b.square, 1]} renderOrder={1} />}
        {myTurn && (
          // The picking plane: the board's top, a little proud so the pieces' own surfaces never matter.
          <mesh position={[b.x, b.y + 0.002, b.z]} rotation-x={-Math.PI / 2} onPointerDown={down} onPointerUp={up}>
            <planeGeometry args={[b.square * 8.4, b.square * 8.4]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
        )}
      </group>
    </group>
  );
}
