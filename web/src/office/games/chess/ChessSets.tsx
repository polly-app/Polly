// The pieces on both chess tables (spec game-room-play, C1): one InstancedMesh per piece type and
// colour, shared by the two tables (12 draw calls for every piece on the floor), placed from each
// table's FEN. A table with no game shows the starting position. Pieces each side has lost stand in
// two rows beside the board, on the capturer's right.
//
// The last move glides (180 ms, a small lift; the knight hops), and castling's rook with it. The
// per-frame ticker exists only while a glide runs.

import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { type InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import type { ChessView, StationView } from "../../../shared/net";
import { axes, captured, type Colour, type PieceType, placements, squarePoint } from "./boardMath";
import { chessLocal, type ChessStation, useChessLocal } from "./chessStore";
import { PIECE_HEIGHT, pieceGeometries } from "./pieces";
import { boardOf, glidesFor, type Glide } from "./tableMath";

export { boardOf, glidesFor };

export const GLIDE_MS = 180;
const HOP = 0.032;
const LIFT = 0.012;
/** Picked up: the piece rises this much. */
const PICKED_LIFT = 0.014;
const CAPTURED_SCALE = 0.82;
const TYPES: PieceType[] = ["p", "n", "b", "r", "q", "k"];
const COLOURS: Colour[] = ["w", "b"];
/** Up to 16 a side a table, two tables. */
const CAPACITY = 32;
const glides = new Map<ChessStation, { moves: Glide; start: number }>();
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export const PIECE_COLOURS: Record<Colour, string> = { w: "#efe3c8", b: "#4b2d1d" };

type Item = { st: ChessStation; type: PieceType; colour: Colour; x: number; z: number; y: number; yaw: number; scale: number; square: string | null };

/** Every piece of a table where it stands now (no glide). */
function itemsOf(st: ChessStation, fen: string, picked: string | null): Item[] {
  const b = boardOf(st);
  const { fwd, right } = axes(b.yaw);
  const out: Item[] = [];
  for (const p of placements(fen)) {
    const [x, z] = squarePoint(b, p.square);
    // Knights look across the board at the other side.
    const yaw = p.colour === "w" ? b.yaw : b.yaw + Math.PI;
    out.push({ st, type: p.type, colour: p.colour, x, z, y: b.y + (p.square === picked ? PICKED_LIFT : 0), yaw, scale: 1, square: p.square });
  }
  const lost = captured(fen);
  const edge = 4 * b.square + 0.045;
  for (const c of COLOURS) {
    // White's losses stand by black's right hand, at black's end; black's by white's.
    const side = c === "w" ? -1 : 1;
    lost[c].forEach((type, i) => {
      const row = Math.floor(i / 8);
      const along = (3.5 - (i % 8)) * b.square * 0.95 * -side;
      const out1 = (edge + row * 0.034) * side;
      out.push({
        st,
        type,
        colour: c,
        x: b.x + right[0] * out1 + fwd[0] * along,
        z: b.z + right[1] * out1 + fwd[1] * along,
        y: b.y,
        yaw: c === "w" ? b.yaw : b.yaw + Math.PI,
        scale: CAPTURED_SCALE,
        square: null,
      });
    });
  }
  return out;
}

const tmp = { m: new Matrix4(), q: new Quaternion(), p: new Vector3(), s: new Vector3(), up: new Vector3(0, 1, 0) };

function write(meshes: Map<string, InstancedMesh>, items: Item[], now: number): void {
  const n = new Map<string, number>();
  for (const it of items) {
    const key = `${it.type}${it.colour}`;
    const mesh = meshes.get(key);
    if (!mesh) continue;
    const i = n.get(key) ?? 0;
    if (i >= CAPACITY) continue;
    n.set(key, i + 1);
    let { x, y, z } = it;
    const g = it.square ? glides.get(it.st) : undefined;
    const m = g?.moves.find((mv) => mv.to === it.square);
    if (g && m) {
      const u = Math.min(1, (now - g.start) / GLIDE_MS);
      const k = u * u * (3 - 2 * u);
      x = m.from[0] + (x - m.from[0]) * k;
      z = m.from[1] + (z - m.from[1]) * k;
      y += Math.sin(Math.PI * u) * (m.hop ? HOP : LIFT);
    }
    tmp.p.set(x, y, z);
    tmp.q.setFromAxisAngle(tmp.up, it.yaw);
    tmp.s.setScalar(it.scale);
    tmp.m.compose(tmp.p, tmp.q, tmp.s);
    mesh.setMatrixAt(i, tmp.m);
  }
  for (const [key, mesh] of meshes) {
    mesh.count = n.get(key) ?? 0;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
}

const fenOf = (v: StationView | null | undefined): string => ((v?.game as ChessView | null)?.fen ?? START_FEN);

/** Runs only while a glide is under way. */
function GlideTicker({ draw, done }: { draw: () => void; done: () => void }) {
  useFrame(() => {
    draw();
    const now = performance.now();
    for (const [st, g] of glides) if (now - g.start >= GLIDE_MS) glides.delete(st);
    if (!glides.size) done();
  });
  return null;
}

export function ChessSets({ views, floor }: { views: Record<ChessStation, StationView | null>; floor: number }) {
  const geoms = pieceGeometries();
  const materials = useMemo(() => ({ w: new MeshStandardMaterial({ color: PIECE_COLOURS.w, roughness: 0.35, metalness: 0 }), b: new MeshStandardMaterial({ color: PIECE_COLOURS.b, roughness: 0.32, metalness: 0 }) }), []);
  const meshes = useRef(new Map<string, InstancedMesh>());
  const seen = useRef(new Map<ChessStation, string[]>());
  const [gliding, setGliding] = useState(false);
  const p1 = useChessLocal("chess1").picked;
  const p2 = useChessLocal("chess2").picked;

  const items = useMemo(() => [...itemsOf("chess1", fenOf(views.chess1), p1), ...itemsOf("chess2", fenOf(views.chess2), p2)], [views.chess1, views.chess2, p1, p2]);

  // A new move on a table: glide it in (one new move only; a reload or a new game just appears).
  useLayoutEffect(() => {
    for (const st of ["chess1", "chess2"] as const) {
      const g = views[st]?.game as ChessView | null | undefined;
      const uci = g?.uci ?? [];
      const was = seen.current.get(st);
      seen.current.set(st, uci);
      if (was && g && uci.length === was.length + 1 && uci.slice(0, -1).every((m, i) => m === was[i])) {
        glides.set(st, { moves: glidesFor(boardOf(st), uci[uci.length - 1], g.fen), start: performance.now() });
        setGliding(true);
        // The piece I picked is gone from under the cursor.
        if (chessLocal.get(st).picked) chessLocal.set(st, { picked: null });
      }
    }
  }, [views.chess1, views.chess2]);

  useLayoutEffect(() => write(meshes.current, items, performance.now()), [items]);

  useLayoutEffect(
    () => () => {
      materials.w.dispose();
      materials.b.dispose();
    },
    [materials],
  );

  return (
    <group position-y={floor}>
      {TYPES.flatMap((t) =>
        COLOURS.map((c) => (
          <instancedMesh
            key={`${t}${c}`}
            ref={(m) => {
              if (m) meshes.current.set(`${t}${c}`, m);
              else meshes.current.delete(`${t}${c}`);
            }}
            args={[geoms[t], materials[c], CAPACITY]}
            castShadow
            frustumCulled={false}
          />
        )),
      )}
      {gliding && <GlideTicker draw={() => write(meshes.current, items, performance.now())} done={() => setGliding(false)} />}
    </group>
  );
}

/** A piece's height, for the drag lift and tests. */
export const heightOf = (t: PieceType): number => PIECE_HEIGHT[t];
