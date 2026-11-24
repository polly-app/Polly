// The agent at a chess table (spec game-room-play, C1): its own character (the seat's look), seen
// by everyone from the table's view. Seated by a lobby, it comes out of the lift, walks along the
// floor's nav grid to the side of its chair, steps in front of it and sits, the way agents sit;
// found already playing (a page that joined late), it is simply in its chair.
//
// Over its head, a tag "<Name>, agent" with its state in words ("Thinking", its away line); a
// remark it makes with a move shows there as a speech bubble for 6 seconds.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Group } from "three";
import type { ChessView, StationView } from "../../../shared/net";
import { avatarById } from "../../characters/catalog";
import { Character } from "../../characters/Character";
import { type Pose, SEAT_TIME, seatBlend } from "../../interior/agentBehavior";
import type { SeatPose } from "../../interior/gameRoom";
import { interiorSession } from "../../interior/interiorStore";
import { layoutFor } from "../../interior/layouts";
import { liftFrame } from "../../interior/liftFrame";
import { findPath, type Point } from "../../interior/nav";
import { onGameEvent } from "../gameStore";
import { chessSeat, GAME_FLOOR } from "../stations";
import type { ChessStation } from "./chessStore";
import { sidePoint, standPoint } from "./tableMath";

const CLIP_SEAT_Y = 0.47;
const SIT_FORWARD = 0.06;
const WALK_SPEED = 1.3;
export const SAY_MS = 6000;

/** The agent's walk: lift cabin, out of its doors, along the nav grid to the chair's side, in front of the chair. */
export function agentRoute(seat: SeatPose): Point[] {
  const lf = liftFrame(GAME_FLOOR);
  const start: Point = [(lf.cabin.x0 + lf.cabin.x1) / 2, (lf.cabin.z0 + lf.cabin.z1) / 2];
  const out: Point = [start[0], lf.cabinFrontZ + 0.8];
  const side = sidePoint(seat, out);
  let mid: Point[] | null = null;
  try {
    mid = findPath(layoutFor(GAME_FLOOR, interiorSession.seed), out, side);
  } catch {
    mid = null;
  }
  return [start, ...(mid ?? [out, side]), standPoint(seat)];
}

type Body = { mode: "walk"; route: Point[]; leg: number; along: number } | { mode: "sit"; t: number } | { mode: "seated" };

function Tag({ name, words, say }: { name: string; words: string | null; say: string | null }) {
  return (
    <div className="ch-tag" data-say={say ? true : undefined}>
      {say ? (
        <span className="ch-say">{say}</span>
      ) : (
        <>
          <span className="ch-tag-name">
            {name}
            <span className="ch-tag-kind">, agent</span>
          </span>
          {words && <span className="ch-tag-state">{words}</span>}
        </>
      )}
    </div>
  );
}

function Agent({ st, seatIndex, name, look, floor, words, arrive }: { st: ChessStation; seatIndex: number; name: string; look: string; floor: number; words: string | null; arrive: boolean }) {
  const seat = chessSeat(st, seatIndex)!;
  const appearance = useMemo(() => ({ avatar: avatarById(look).id, badge: null }), [look]);
  const group = useRef<Group>(null);
  const body = useRef<Body>(arrive ? { mode: "walk", route: agentRoute(seat), leg: 0, along: 0 } : { mode: "seated" });
  const [action, setAction] = useState<"walk" | "sit" | "idle">(arrive ? "walk" : "sit");
  const [moving, setMoving] = useState(arrive);
  const [say, setSay] = useState<string | null>(null);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const off = onGameEvent(st, (ev) => {
      if (ev.k !== "say" || ev.seat !== seatIndex) return;
      setSay(ev.text);
      if (t) clearTimeout(t);
      t = setTimeout(() => setSay(null), SAY_MS);
    });
    return () => {
      off();
      if (t) clearTimeout(t);
    };
  }, [st, seatIndex]);

  const place = (x: number, y: number, z: number, yaw: number) => {
    const g = group.current;
    if (!g) return;
    g.position.set(x, floor + y, z);
    g.rotation.y = yaw;
  };
  const seatedPose = (u: number) => {
    const [sx, sz] = standPoint(seat);
    const p = seatBlend({ x: sx, z: sz, yaw: seat.yaw, y: 0, sit: 0 } as Pose, { x: seat.x, z: seat.z, yaw: seat.yaw, y: seat.seatY, sit: 1 } as Pose, u);
    place(p.x + Math.sin(p.yaw) * SIT_FORWARD * p.sit, p.y - CLIP_SEAT_Y * p.sit, p.z + Math.cos(p.yaw) * SIT_FORWARD * p.sit, p.yaw);
  };

  // Seated: one placement, no per-frame work.
  useEffect(() => {
    if (!moving) seatedPose(1);
  });

  return (
    <>
      {moving && (
        <Mover
          step={(dt) => {
            const b = body.current;
            if (b.mode === "walk") {
              let left = dt * WALK_SPEED;
              while (left > 0 && b.leg < b.route.length - 1) {
                const [ax, az] = b.route[b.leg];
                const [bx, bz] = b.route[b.leg + 1];
                const len = Math.hypot(bx - ax, bz - az);
                const take = Math.min(left, len - b.along);
                b.along += take;
                left -= take;
                if (b.along >= len - 1e-6) {
                  b.leg += 1;
                  b.along = 0;
                }
              }
              if (b.leg >= b.route.length - 1) {
                body.current = { mode: "sit", t: 0 };
                setAction("sit");
                return;
              }
              const [ax, az] = b.route[b.leg];
              const [bx, bz] = b.route[b.leg + 1];
              const len = Math.hypot(bx - ax, bz - az) || 1;
              const k = b.along / len;
              place(ax + (bx - ax) * k, 0, az + (bz - az) * k, Math.atan2(bx - ax, bz - az));
            } else if (b.mode === "sit") {
              b.t += dt;
              const u = Math.min(b.t / SEAT_TIME, 1);
              seatedPose(u);
              if (u >= 1) {
                body.current = { mode: "seated" };
                setMoving(false);
              }
            }
          }}
        />
      )}
      <Character groupRef={group} appearance={appearance} action={action} phase={0.37} label={<Tag name={name} words={words} say={say} />} />
    </>
  );
}

/** The per-frame step, mounted only while the agent walks or sits down. */
function Mover({ step }: { step: (dt: number) => void }) {
  useFrame((_, dt) => step(Math.min(dt, 0.1)));
  return null;
}

/** The agent seated at a table, if one is. */
export function ChessAgent({ st, view, floor }: { st: ChessStation; view: StationView | null; floor: number }) {
  const i = view ? view.seats.findIndex((s) => s.kind === "agent") : -1;
  // It walks in only when seated by a lobby this page saw; a game already on shows it seated.
  const arrive = useRef<Record<string, boolean>>({});
  if (!view || i < 0 || view.phase === "idle") return null;
  const s = view.seats[i] as Extract<StationView["seats"][number], { kind: "agent" }>;
  const key = `${st}:${s.agentId}:${i}`;
  if (arrive.current[key] === undefined) arrive.current[key] = view.phase === "lobby";
  const g = view.game as ChessView | null;
  const side = i === 0 ? "w" : "b";
  const words = g?.away?.side === side ? g.away.text : g && !g.result && view.phase === "playing" && g.turn === side ? "Thinking" : null;
  return <Agent key={key} st={st} seatIndex={i} name={s.name} look={s.look} floor={floor} words={words} arrive={arrive.current[key]} />;
}
