// Darts on the phone: "Tap to start" asks for motion (iOS needs the tap) and calibrates; then tilt
// aims (sent as live aim, 10 a second) and a forward flick throws. Without motion sensors the dart
// picture takes a pull-down-and-push-up instead.

import { useCallback, useEffect, useRef, useState } from "react";
import type { PadClientMessage } from "../shared/net";
import { readFlick, readPullPush, tiltToAim, type Calib, type MotionSample } from "../shared/net/games/darts/flick";
import { BOARD, SEGMENTS } from "../shared/net/games/darts/board";

type Props = { myTurn: boolean; send: (m: PadClientMessage) => void };
type Step = "start" | "live" | "touch" | "denied";
type PermissionApi = { requestPermission?: () => Promise<"granted" | "denied"> };

const AIM_MS = 100;
const COOL_MS = 900;
const WINDOW_MS = 400;

async function askMotion(): Promise<boolean> {
  if (typeof DeviceMotionEvent === "undefined" || !window.isSecureContext) return false;
  try {
    const m = (DeviceMotionEvent as unknown as PermissionApi).requestPermission;
    const o = typeof DeviceOrientationEvent !== "undefined" ? (DeviceOrientationEvent as unknown as PermissionApi).requestPermission : undefined;
    if (m) {
      const [a, b] = await Promise.all([m.call(DeviceMotionEvent), o ? o.call(DeviceOrientationEvent) : Promise.resolve("granted" as const)]);
      return a === "granted" && b === "granted";
    }
    return true;
  } catch {
    return false;
  }
}

export function Darts({ myTurn, send }: Props) {
  const [step, setStep] = useState<Step>("start");
  const [aim, setAim] = useState<[number, number]>([0, 0]);
  const [last, setLast] = useState<string | null>(null);
  const tilt = useRef({ beta: 0, gamma: 0, seen: false });
  const calib = useRef<Calib>({ beta: 0, gamma: 0 });
  const samples = useRef<MotionSample[]>([]);
  const lastSent = useRef(0);
  const cool = useRef(0);
  const aimRef = useRef<[number, number]>([0, 0]);
  const turnRef = useRef(myTurn);
  turnRef.current = myTurn;

  const throwDart = useCallback(
    (power: number, wobble: number) => {
      send({ t: "g-act", st: "darts", a: { k: "throw", aim: aimRef.current, power, wobble } });
      setLast(power < 0.45 ? "A soft one" : power > 0.8 ? "A hard one" : "A clean throw");
    },
    [send],
  );

  useEffect(() => {
    if (step !== "live") return;
    const orient = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      tilt.current = { beta: e.beta, gamma: e.gamma, seen: true };
      const a = tiltToAim(e.beta, e.gamma, calib.current);
      aimRef.current = a;
      setAim(a);
      const now = performance.now();
      if (turnRef.current && now - lastSent.current >= AIM_MS) {
        lastSent.current = now;
        send({ t: "g-aim", st: "darts", v: a });
      }
    };
    const motion = (e: DeviceMotionEvent) => {
      const acc = e.acceleration;
      if (!acc) return;
      const now = performance.now();
      const buf = samples.current;
      buf.push({ t: now, ax: acc.x ?? 0, ay: acc.y ?? 0, az: acc.z ?? 0, beta: tilt.current.beta, gamma: tilt.current.gamma });
      while (buf.length && now - buf[0].t > WINDOW_MS) buf.shift();
      if (!turnRef.current || now < cool.current) return;
      const t = readFlick(buf);
      if (!t) return;
      cool.current = now + COOL_MS;
      samples.current = [];
      throwDart(t.power, t.wobble);
    };
    window.addEventListener("deviceorientation", orient);
    window.addEventListener("devicemotion", motion);
    return () => {
      window.removeEventListener("deviceorientation", orient);
      window.removeEventListener("devicemotion", motion);
    };
  }, [step, send, throwDart]);

  const start = async () => {
    if (!(await askMotion())) return setStep("denied");
    calib.current = { beta: tilt.current.beta, gamma: tilt.current.gamma };
    setStep("live");
    // Calibrate on the first reading after the tap.
    const once = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      calib.current = { beta: e.beta, gamma: e.gamma };
      window.removeEventListener("deviceorientation", once);
    };
    window.addEventListener("deviceorientation", once);
  };

  const recalibrate = () => {
    calib.current = { beta: tilt.current.beta, gamma: tilt.current.gamma };
  };

  // Touch fallback: pull down, push up on the board.
  const pts = useRef<{ t: number; x: number; y: number }[]>([]);
  const board = useRef<HTMLDivElement>(null);
  const toAim = (x: number, y: number): [number, number] => {
    const r = board.current!.getBoundingClientRect();
    const s = (BOARD.doubleOut * 1.25) / (r.width / 2);
    return [Math.round((x - r.left - r.width / 2) * s * 1000) / 1000, Math.round(-(y - r.top - r.height / 2) * s * 1000) / 1000];
  };
  const onDown = (e: React.PointerEvent) => {
    if (step !== "touch" && step !== "denied") return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pts.current = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }];
    const a = toAim(e.clientX, e.clientY);
    aimRef.current = a;
    setAim(a);
    if (myTurn) send({ t: "g-aim", st: "darts", v: a });
  };
  const onMove = (e: React.PointerEvent) => {
    if (pts.current.length) pts.current.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
  };
  const onUp = (e: React.PointerEvent) => {
    if (!pts.current.length) return;
    pts.current.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    const t = readPullPush(pts.current);
    pts.current = [];
    if (t && myTurn) throwDart(t.power, t.wobble);
    else if (myTurn) setLast("Pull down, then push up quickly");
  };

  return (
    <section className="pad-card pad-play">
      {step === "start" && (
        <div className="pad-intro">
          <p className="pad-copy">Hold your phone upright, screen toward you. Tilt to aim, then flick it forward to throw.</p>
          <button className="pad-btn" onClick={() => void start()}>
            Tap to start
          </button>
          <button className="pad-btn-quiet" onClick={() => setStep("touch")}>
            Use touch instead
          </button>
        </div>
      )}
      {step !== "start" && (
        <>
          <div ref={board} className="pad-board" style={{ touchAction: "none" }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (pts.current = [])}>
            <Board aim={aim} />
          </div>
          <p className="pad-hint">
            {step === "denied"
              ? "Motion isn't available here, so use touch: press on the board, pull down, then push up."
              : step === "touch"
                ? "Press where you aim, pull down, then push up to throw."
                : myTurn
                  ? "Tilt to aim, flick forward to throw."
                  : "Wait for your turn."}
          </p>
          {last && <p className="pad-sub">{last}</p>}
          {step === "live" && (
            <button className="pad-btn-quiet" onClick={recalibrate}>
              Recalibrate
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** A plain dartboard with the aim cross. Board units: metres, drawn at 1.25 times the double ring. */
function Board({ aim }: { aim: [number, number] }) {
  const R = BOARD.doubleOut * 1.25;
  const ring = (r: number) => (r / R) * 100;
  const wedges = SEGMENTS.map((_, i) => {
    const a0 = ((i * 18 - 9) * Math.PI) / 180;
    const a1 = ((i * 18 + 9) * Math.PI) / 180;
    const r = ring(BOARD.doubleOut);
    return (
      <path
        key={i}
        d={`M0 0 L${r * Math.sin(a0)} ${-r * Math.cos(a0)} A${r} ${r} 0 0 1 ${r * Math.sin(a1)} ${-r * Math.cos(a1)} Z`}
        className={i % 2 ? "pad-wedge-a" : "pad-wedge-b"}
      />
    );
  });
  const [x, y] = aim;
  return (
    <svg viewBox="-100 -100 200 200" className="pad-svg" aria-label="Dartboard">
      <circle r={100} className="pad-surround" />
      {wedges}
      <circle r={ring(BOARD.doubleIn)} className="pad-ring-line" />
      <circle r={ring(BOARD.trebleOut)} className="pad-ring-line" />
      <circle r={ring(BOARD.trebleIn)} className="pad-ring-line" />
      <circle r={ring(BOARD.outerBull)} className="pad-bull-outer" />
      <circle r={ring(BOARD.bull)} className="pad-bull" />
      {SEGMENTS.map((n, i) => {
        const a = (i * 18 * Math.PI) / 180;
        const r = ring(BOARD.doubleOut) + 8;
        return (
          <text key={n} x={r * Math.sin(a)} y={-r * Math.cos(a) + 3} className="pad-num">
            {n}
          </text>
        );
      })}
      <g transform={`translate(${ring(x)} ${-ring(y)})`} className="pad-aim">
        <circle r={6} />
        <path d="M-10 0 H-3 M3 0 H10 M0 -10 V-3 M0 3 V10" />
      </g>
    </svg>
  );
}
