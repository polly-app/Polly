// Draw & guess on the phone: a square canvas (0..1000 both ways), six colours, two sizes, eraser,
// undo and clear. Only while the owner is the drawer. Strokes go out in batches every 100 ms, each
// frame well under 2 KB; a stroke longer than one batch carries on with `j: 1` pieces.

import { useCallback, useEffect, useRef, useState } from "react";
import type { PadClientMessage, Stroke } from "../shared/net";
import { undoStrokes } from "../shared/net/games/draw/rules";
import { DRAW_COLOUR_NAMES, DRAW_COLOURS, DRAW_PAPER, DRAW_WIDTHS, ERASER_WIDTH } from "../shared/net/games/draw/palette";

type Props = { myTurn: boolean; send: (m: PadClientMessage) => void };

const BATCH_MS = 100;
/** Numbers (x and y) per piece: about 6 characters each keeps a frame near 1 KB. */
const PIECE_MAX = 160;

type Live = { c: number; w: 0 | 1; p: number[]; sent: number; started: boolean };

export function paintStroke(g: CanvasRenderingContext2D, s: Stroke, scale: number) {
  g.strokeStyle = s.c < 0 ? DRAW_PAPER : DRAW_COLOURS[s.c] ?? DRAW_COLOURS[0];
  g.fillStyle = g.strokeStyle;
  g.lineWidth = (s.c < 0 ? ERASER_WIDTH : DRAW_WIDTHS[s.w]) * scale;
  g.lineCap = "round";
  g.lineJoin = "round";
  if (s.p.length === 2) {
    g.beginPath();
    g.arc(s.p[0] * scale, s.p[1] * scale, g.lineWidth / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  g.beginPath();
  for (let i = 0; i < s.p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, s.p[i] * scale, s.p[i + 1] * scale);
  g.stroke();
}

export function Draw({ myTurn, send }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [colour, setColour] = useState(0);
  const [size, setSize] = useState<0 | 1>(0);
  const [eraser, setEraser] = useState(false);
  const strokes = useRef<Stroke[]>([]);
  const live = useRef<Live | null>(null);
  const turn = useRef(myTurn);
  turn.current = myTurn;

  const scale = () => (canvas.current ? canvas.current.width / 1000 : 1);

  const redraw = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    g.fillStyle = DRAW_PAPER;
    g.fillRect(0, 0, c.width, c.height);
    for (const s of strokes.current) paintStroke(g, s, scale());
    const l = live.current;
    if (l && l.p.length) paintStroke(g, { c: l.c, w: l.w, p: l.p }, scale());
  }, []);

  // Size the canvas to its box (square), at the screen's pixel density.
  useEffect(() => {
    const c = canvas.current!;
    const fit = () => {
      const w = Math.round(c.clientWidth * (window.devicePixelRatio || 1));
      if (c.width !== w) {
        c.width = w;
        c.height = w;
        redraw();
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    return () => ro.disconnect();
  }, [redraw]);

  // A new round (or no longer drawing): a clean page.
  useEffect(() => {
    strokes.current = [];
    live.current = null;
    redraw();
  }, [myTurn, redraw]);

  /** Sends what the live stroke drew since the last batch. */
  const flush = useCallback(() => {
    const l = live.current;
    if (!l || l.p.length <= l.sent) return;
    const out: Stroke[] = [];
    // A carried-on stroke starts at the last point already sent, so the pieces join up.
    const pts = l.p.slice(l.started ? l.sent - 2 : 0);
    for (let i = 0; i < pts.length; i += PIECE_MAX - 2) {
      const p = pts.slice(i, i + PIECE_MAX);
      if (i > 0 && p.length <= 2) break;
      out.push(l.started || i > 0 ? { c: l.c, w: l.w, p, j: 1 } : { c: l.c, w: l.w, p });
    }
    l.started = true;
    l.sent = l.p.length;
    if (!out.length) return;
    strokes.current.push(...out);
    for (const piece of out) send({ t: "g-act", st: "draw", a: { k: "strokes", s: [piece] } });
  }, [send]);

  useEffect(() => {
    if (!myTurn) return;
    const t = setInterval(flush, BATCH_MS);
    return () => clearInterval(t);
  }, [myTurn, flush]);

  const at = (e: React.PointerEvent): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    const k = 1000 / r.width;
    return [Math.max(0, Math.min(1000, Math.round((e.clientX - r.left) * k))), Math.max(0, Math.min(1000, Math.round((e.clientY - r.top) * k)))];
  };

  const onDown = (e: React.PointerEvent) => {
    if (!turn.current) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    live.current = { c: eraser ? -1 : colour, w: size, p: at(e), sent: 0, started: false };
    redraw();
  };
  const onMove = (e: React.PointerEvent) => {
    const l = live.current;
    if (!l) return;
    const [x, y] = at(e);
    const n = l.p.length;
    if (Math.abs(l.p[n - 2] - x) + Math.abs(l.p[n - 1] - y) < 4) return;
    l.p.push(x, y);
    const g = canvas.current!.getContext("2d")!;
    paintStroke(g, { c: l.c, w: l.w, p: l.p.slice(-4) }, scale());
  };
  const onUp = () => {
    if (!live.current) return;
    flush();
    live.current = null;
  };

  const undo = () => {
    onUp();
    strokes.current = undoStrokes(strokes.current);
    redraw();
    send({ t: "g-act", st: "draw", a: { k: "undo" } });
  };
  const clear = () => {
    onUp();
    strokes.current = [];
    redraw();
    send({ t: "g-act", st: "draw", a: { k: "clear" } });
  };

  return (
    <section className="pad-card pad-play">
      <canvas
        ref={canvas}
        className="pad-canvas"
        data-off={!myTurn || undefined}
        style={{ touchAction: "none" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        aria-label="Drawing canvas"
      />
      {myTurn ? (
        <div className="pad-tools">
          <div className="pad-swatches" role="radiogroup" aria-label="Colour">
            {DRAW_COLOURS.map((hex, i) => (
              <button
                key={hex}
                className="pad-swatch"
                role="radio"
                aria-checked={!eraser && colour === i}
                aria-label={DRAW_COLOUR_NAMES[i]}
                style={{ background: hex }}
                onClick={() => {
                  setColour(i);
                  setEraser(false);
                }}
              />
            ))}
          </div>
          <div className="pad-toolrow">
            <div className="pad-seg" role="radiogroup" aria-label="Brush">
              <button role="radio" aria-checked={!eraser && size === 0} onClick={() => (setSize(0), setEraser(false))}>
                Thin
              </button>
              <button role="radio" aria-checked={!eraser && size === 1} onClick={() => (setSize(1), setEraser(false))}>
                Thick
              </button>
              <button role="radio" aria-checked={eraser} onClick={() => setEraser(true)}>
                Eraser
              </button>
            </div>
            <button className="pad-btn-soft" onClick={undo}>
              Undo
            </button>
            <button className="pad-btn-soft" onClick={clear}>
              Clear
            </button>
          </div>
        </div>
      ) : (
        <p className="pad-hint">The canvas opens when it's your turn to draw.</p>
      )}
    </section>
  );
}
