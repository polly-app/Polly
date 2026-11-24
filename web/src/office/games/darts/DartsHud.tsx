// The darts HUD (spec game-room-play, C2): a small card with the scores, this turn's darts and what
// to do, and on my turn without a phone the mouse throw: the pointer aims the cross on the board;
// press, pull down and push up fast to throw (`readPullPush`). The aim goes to the room at most ten
// times a second, so the others see the cross move.

import { useEffect, useMemo, useRef, useState } from "react";
import "./darts.css";
import type { DartsView } from "../../../shared/net";
import { readPullPush } from "../../../shared/net/games/darts/flick";
import { sendGame } from "../gameStore";
import type { HudProps } from "../types";
import { AimThrottle, myAim, pointerToBoard, setMyAim } from "./aim";

type Pt = { t: number; x: number; y: number };

/** The mouse throw over the whole window while it is my turn. */
function ThrowPad() {
  const throttle = useMemo(() => new AimThrottle((v) => void sendGame({ t: "g-aim", st: "darts", v })), []);
  const pts = useRef<Pt[] | null>(null);
  const held = useRef<[number, number] | null>(null);
  const [miss, setMiss] = useState(false);
  useEffect(() => () => throttle.stop(), [throttle]);
  useEffect(() => {
    if (!miss) return;
    const t = setTimeout(() => setMiss(false), 2200);
    return () => clearTimeout(t);
  }, [miss]);

  const aimAt = (e: React.PointerEvent) => {
    const a = pointerToBoard(e.clientX, e.clientY);
    if (!a) return;
    setMyAim(a);
    throttle.push(a);
  };
  return (
    <div
      className="dt-capture"
      onPointerMove={(e) => {
        if (pts.current) pts.current.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
        else aimAt(e);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        aimAt(e);
        held.current = myAim();
        pts.current = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }];
      }}
      onPointerUp={(e) => {
        const p = pts.current;
        pts.current = null;
        if (!p) return;
        p.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
        const r = readPullPush(p);
        const aim = held.current;
        held.current = null;
        if (!r || !aim) return setMiss(true);
        setMyAim(aim);
        sendGame({ t: "g-act", st: "darts", a: { k: "throw", aim, power: r.power, wobble: r.wobble } });
      }}
      onPointerCancel={() => {
        pts.current = null;
        held.current = null;
      }}
    >
      {miss && <div className="dt-tip">Pull down, then push up quickly</div>}
    </div>
  );
}

export function DartsHud({ view, me }: HudProps) {
  const g = view.game as DartsView | null;
  if (!g) return null;
  const names = view.seats.map((s) => (s.kind === "person" && s.id === me ? "You" : s.name));
  const over = view.phase === "over" || g.winner !== null;
  const thrower = view.seats[g.turn];
  const myTurn = !over && view.phase === "playing" && thrower?.kind === "person" && thrower.id === me;
  const pad = view.pads.includes(me);
  const darts = g.darts.length ? g.darts : (g.prev?.darts ?? []);
  const showPrev = !g.darts.length && !!g.prev;
  const hint = over
    ? g.winner !== null
      ? `${names[g.winner]} ${names[g.winner] === "You" ? "win" : "wins"}${g.best !== null ? `, checkout ${g.best}` : ""}`
      : "Game over"
    : myTurn
      ? pad
        ? "Throw with your phone"
        : "Aim with the mouse. Press, pull down, then push up to throw."
      : `${names[g.turn] ?? "Someone"} is throwing`;
  return (
    <>
      {myTurn && !pad && <ThrowPad />}
      <div className="gm-card dt-card" aria-live="polite">
        <span className="gm-kicker">Darts 301</span>
        <ul className="dt-scores">
          {names.map((n, i) => (
            <li key={i} data-now={(!over && i === g.turn) || undefined} data-won={(over && i === g.winner) || undefined}>
              <span className="dt-name">{n}</span>
              <span className="dt-left">{g.scores[i]}</span>
            </li>
          ))}
        </ul>
        <div className="dt-turn">
          <span className="dt-turn-label">{showPrev ? "Last turn" : "This turn"}</span>
          {[0, 1, 2].map((i) => (
            <span key={i} className="dt-dart" data-empty={!darts[i] || undefined}>
              {darts[i] ? (darts[i].label === "MISS" ? "Miss" : darts[i].label) : "–"}
            </span>
          ))}
          {(showPrev ? g.prev?.bust : g.bust && g.darts.length > 0) && <span className="dt-bust">Bust</span>}
        </div>
        <p className="dt-hint">{hint}</p>
      </div>
    </>
  );
}
