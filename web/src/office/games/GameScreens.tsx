// The Game Room's screens (spec game-room-play, part B): the game board on the Core (`L26-G1`,
// what is on now and today's bests), the darts score (`L26-DARTS`), the bowling sheet over lane 1
// (`L26-BOWL`) and the day's board over lane 2 (`L26-BOWL2`), the drawing corner's big screen
// (`L26-DRAW`), and the fixed pictures: the lanes' masking unit and the arcade cabinets. The bezels are the floor's
// kit pieces; this hangs a picture on each face: one canvas texture per screen, painted only when
// its painter's input changes. Nothing runs per frame.

import { useEffect, useMemo } from "react";
import { CanvasTexture, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import type { GameBoard, StationView } from "../../shared/net";
import type { ScreenPose } from "../interior/gameRoom";
import { useBowlingLocal } from "./bowling/local";
import { useBoard, useGames } from "./gameStore";
import { GAMES } from "./registry";
import { canvasSize } from "./screenCanvas";
import { paintBoard } from "./boardPaint";
import { paintArcade, paintMarquee, paintMask, paintNeonWord, paintPoster, paintSign } from "./roomArt";
import { room } from "./stations";
import type { Painter } from "./types";

/** Draws a screen's picture in front of its face. */
function Screen({ pose, floor, paint, input, extra, version }: { pose: ScreenPose; floor: number; paint: Painter; input: StationView | null; extra?: unknown; version: unknown }) {
  const size = useMemo(() => canvasSize(pose.w, pose.h), [pose.w, pose.h]);
  const made = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = size.w;
    canvas.height = size.h;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 16;
    const material = new MeshBasicMaterial({ map: texture, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const geometry = new PlaneGeometry(pose.w, pose.h);
    return { canvas, texture, material, geometry };
  }, [pose.w, pose.h, size]);
  useEffect(
    () => () => {
      made.texture.dispose();
      made.material.dispose();
      made.geometry.dispose();
    },
    [made],
  );
  useEffect(() => {
    const ctx = made.canvas.getContext("2d");
    if (!ctx) return;
    const draw = () => {
      paint(ctx, size.w, size.h, input, extra);
      made.texture.needsUpdate = true;
    };
    draw();
    // The system font may come in late in a fresh page: draw once more when it has.
    let live = true;
    void document.fonts?.ready.then(() => live && draw());
    return () => {
      live = false;
    };
    // `version` stands for `extra` (the drawing): repaint when it moves on.
  }, [made, paint, input, version, size]);
  // 2 mm proud of the face, so it never fights the bezel's glass.
  const fx = Math.sin(pose.yaw) * 0.002;
  const fz = Math.cos(pose.yaw) * 0.002;
  return <mesh geometry={made.geometry} material={made.material} position={[pose.x + fx, floor + pose.y, pose.z + fz]} rotation={[-(pose.tilt ?? 0), pose.yaw, 0, "YXZ"]} />;
}

const boardPainter: Painter = (ctx, w, h, _v, extra) => paintBoard(ctx, w, h, (extra as GameBoard | null) ?? null);
const maskPainter: Painter = (ctx, w, h) => paintMask(ctx, w, h);
const arcadePainter: Painter = (ctx, w, h, _v, extra) => paintArcade(ctx, w, h, extra as number);
const marqueePainter: Painter = (ctx, w, h, _v, extra) => paintMarquee(ctx, w, h, extra as number);
const signPainter: Painter = (ctx, w, h) => paintSign(ctx, w, h);
const dartsSignPainter: Painter = (ctx, w, h) => paintNeonWord(ctx, w, h, "DARTS");
const posterPainter: Painter = (ctx, w, h, _v, extra) => paintPoster(ctx, w, h, extra as number);

export function GameScreens({ floor }: { floor: number }) {
  const g = room();
  const s = useGames();
  const board = useBoard();
  // While a ball rolls, the sheet over the lane shows the game as it was before it.
  const bowl = useBowlingLocal();
  const live = s.views.bowling ?? null;
  const bowlingShown = useMemo(() => (live && bowl.busy && bowl.held ? { ...live, game: bowl.held } : live), [live, bowl.busy, bowl.held]);
  return (
    <group>
      <Screen pose={g.board} floor={floor} paint={boardPainter} input={null} extra={board} version={board} />
      <Screen pose={g.bowling.board} floor={floor} paint={boardPainter} input={null} extra={board} version={board} />
      <Screen pose={g.bowling.mask} floor={floor} paint={maskPainter} input={null} version={0} />
      {g.signs.map((s) => (
        <Screen key={s.id} pose={s} floor={floor} paint={signPainter} input={null} version={0} />
      ))}
      {g.arcade.map((a, i) => (
        <group key={a.screen.id}>
          <Screen pose={a.screen} floor={floor} paint={arcadePainter} input={null} extra={i} version={i} />
          {a.marquee && <Screen pose={a.marquee} floor={floor} paint={marqueePainter} input={null} extra={i} version={i} />}
        </group>
      ))}
      {GAMES.darts.paint && <Screen pose={g.darts.score} floor={floor} paint={GAMES.darts.paint} input={s.views.darts ?? null} version={s.views.darts} />}
      <Screen pose={g.darts.sign} floor={floor} paint={dartsSignPainter} input={null} version={0} />
      {g.posters.map((p, i) => (
        <Screen key={p.id} pose={p} floor={floor} paint={posterPainter} input={null} extra={i} version={i} />
      ))}
      {g.pinballArt.map((p, i) => (
        <Screen key={p.id} pose={p} floor={floor} paint={posterPainter} input={null} extra={i + 2} version={i + 2} />
      ))}
      {GAMES.bowling.paint && <Screen pose={g.bowling.score} floor={floor} paint={GAMES.bowling.paint} input={bowlingShown} version={bowlingShown} />}
      {GAMES.draw.paint && <Screen pose={g.draw.screen} floor={floor} paint={GAMES.draw.paint} input={s.views.draw ?? null} extra={s.strokes} version={s.strokesVersion} />}
    </group>
  );
}
