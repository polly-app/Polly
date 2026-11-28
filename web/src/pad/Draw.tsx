// Draw & guess on the phone. The drawer picks one of three words here or on the Mac, then draws on a
// square canvas (0..1000 both ways): six colours, two sizes, eraser, undo and clear, strokes sent in
// batches every 100 ms, each frame well under 2 KB (a stroke longer than one batch carries on with
// `j: 1` pieces). Everyone else gets the blanks, the clock and a guess box, with the guesses as
// they come. Between rounds: the word and the top three.

import { useCallback, useEffect, useRef, useState } from "react";
import type { PadClientMessage, PadView, Stroke } from "../shared/net";
import { undoStrokes } from "../shared/net/games/draw/rules";
import { DRAW_COLOUR_NAMES, DRAW_COLOURS, DRAW_PAPER, DRAW_WIDTHS, ERASER_WIDTH } from "../shared/net/games/draw/palette";
import { buzz, type PadEvents } from "./socket";

type Props = { view: PadView; myTurn: boolean; send: (m: PadClientMessage) => void; events: PadEvents; skew: number };

const BATCH_MS = 100;
/** Numbers (x and y) per piece: about 6 characters each keeps a frame near 1 KB. */
const PIECE_MAX = 160;
const FEED_MAX = 5;

type Live = { c: number; w: 0 | 1; p: number[]; sent: number; started: boolean };
type Line = { id: number; text: string; kind: "guess" | "got" | "close" };

export function paintStroke(g: CanvasRenderingContext2D, s: Stroke, scale: number) {
  g.strokeStyle = s.c < 0 ? DRAW_PAPER : (DRAW_COLOURS[s.c] ?? DRAW_COLOURS[0]);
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

/** Seconds left on the round, ticking while it runs. */
function useLeft(deadline: number, skew: number, on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [on]);
  return Math.max(0, Math.ceil((deadline - (now + skew)) / 1000));
}

export function Draw({ view, myTurn, send, events, skew }: Props) {
  const d = view.d?.k === "draw" ? view.d : null;
  const running = !!d && (d.phase === "choosing" || d.phase === "drawing");
  const left = useLeft(d?.deadline ?? 0, skew, running);
  const [feed, setFeed] = useState<Line[]>([]);
  const n = useRef(0);

  useEffect(() => setFeed([]), [d?.round]);
  useEffect(
    () =>
      events.on(({ st, ev }) => {
        if (st !== "draw") return;
        const e = ev as { k: string; name?: string; text?: string; points?: number; who?: string };
        let line: Line | null = null;
        if (e.k === "guess" && e.text) line = { id: ++n.current, text: `${e.name || "Someone"}: ${e.text}`, kind: "guess" };
        else if (e.k === "got") line = { id: ++n.current, text: `${e.name || "Someone"} got it`, kind: "got" };
        else if (e.k === "close") {
          line = { id: ++n.current, text: "Close!", kind: "close" };
          buzz(20);
        }
        if (line) setFeed((was) => [...was, line!].slice(-FEED_MAX));
      }),
    [events],
  );

  if (!d) {
    return (
      <section className="pad-play pad-drawmode">
        <div className="pad-card pad-scorecard">
          <div className="pad-kicker">Draw & guess</div>
          <div className="pad-line">{view.sub ?? "Waiting for the next round"}</div>
        </div>
      </section>
    );
  }

  const clock = running ? `${left} s` : null;
  const head =
    d.phase === "over"
      ? "Game over"
      : d.phase === "reveal"
        ? `The word was ${d.word ?? ""}`
        : d.drawer
          ? d.phase === "choosing"
            ? "Pick a word to draw"
            : `Draw: ${d.word ?? ""}`
          : d.phase === "choosing"
            ? `${d.drawerName} is picking a word`
            : d.got
              ? "You got it"
              : `${d.drawerName} is drawing`;

  return (
    <section className="pad-play pad-drawmode">
      <div className="pad-card pad-scorecard">
        <div className="pad-score-top">
          <div>
            <div className="pad-kicker">
              Round {d.round} of {d.rounds} · {d.score} points
            </div>
            <div className="pad-line">{head}</div>
          </div>
          {clock && <span className="pad-clock" data-low={left <= 10 || undefined}>{clock}</span>}
        </div>
        {!d.drawer && d.phase === "drawing" && <div className="pad-blanks">{d.blanks}</div>}
      </div>

      {d.drawer && d.phase === "choosing" && d.choices && (
        <div className="pad-card pad-choices">
          {d.choices.map((w, i) => (
            <button key={i} className="pad-btn" onClick={() => send({ t: "g-act", st: "draw", a: { k: "pick", i } })}>
              {w}
            </button>
          ))}
        </div>
      )}

      {d.drawer && d.phase === "drawing" ? (
        <Canvas myTurn={myTurn} send={send} round={d.round} feed={feed} />
      ) : !d.drawer && d.phase === "drawing" ? (
        <Guess send={send} done={d.got} feed={feed} />
      ) : d.phase === "reveal" || d.phase === "over" ? (
        <div className="pad-card">
          <div className="pad-kicker">{d.phase === "over" ? "Final" : "Leaders"}</div>
          <ol className="pad-top">
            {d.top.map((p, i) => (
              <li key={i}>
                <span>{p.name}</span>
                <strong>{p.n}</strong>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        !d.drawer && <p className="pad-hint">Look at the screen on your Mac: the drawing starts in a moment.</p>
      )}
    </section>
  );
}

function Guess({ send, done, feed }: { send: Props["send"]; done: boolean; feed: Line[] }) {
  const [text, setText] = useState("");
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || done) return;
    send({ t: "g-act", st: "draw", a: { k: "guess", text: t.slice(0, 60) } });
    setText("");
  };
  return (
    <div className="pad-card pad-guess">
      <form className="pad-guess-row" onSubmit={submit}>
        <input
          className="pad-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={done ? "You got it. Wait for the next round" : "Type your guess"}
          disabled={done}
          maxLength={60}
          autoComplete="off"
          autoCorrect="off"
          enterKeyHint="send"
        />
        <button className="pad-btn pad-btn-small" type="submit" disabled={done || !text.trim()}>
          Guess
        </button>
      </form>
      <ul className="pad-feed" aria-live="polite">
        {feed.map((l) => (
          <li key={l.id} data-kind={l.kind}>
            {l.text}
          </li>
        ))}
      </ul>
      <p className="pad-hint">The drawing is on your Mac's screen.</p>
    </div>
  );
}

function Canvas({ myTurn, send, round, feed }: { myTurn: boolean; send: Props["send"]; round: number; feed: Line[] }) {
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
      const w = Math.round(c.clientWidth * Math.min(3, window.devicePixelRatio || 1));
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

  // A new round: a clean page.
  useEffect(() => {
    strokes.current = [];
    live.current = null;
    redraw();
  }, [round, redraw]);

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
    try {
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } catch {
      // Not a pointer the browser tracks: fine without capture.
    }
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
    <div className="pad-card pad-drawcard">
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
      {feed.length > 0 && (
        <ul className="pad-feed" aria-live="polite">
          {feed.slice(-2).map((l) => (
            <li key={l.id} data-kind={l.kind}>
              {l.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
