// Draw & guess on each player's screen (spec game-room-play, C1): a panel with the drawing stroke by
// stroke, the blanks, the time in words with a thin bar, and a small leaderboard in its corner.
//
//  - The drawer, choosing: three words to pick from. Drawing: the mouse on the panel's paper, six
//    colours, two sizes, an eraser, undo and clear. Strokes go to the room every 100 ms in pieces of
//    about 1 KB (a long stroke carries on with `j: 1` pieces), drawn here at once and kept until the
//    room sends them back.
//  - Everyone else: the guess bar at the bottom (Enter in the world puts the cursor there), and a
//    feed of wrong guesses, who got it, and "close!" (only to whoever was close).
//  - Between rounds: the word and the round's points. At the end: the top three and everyone.
//
// With my phone connected the phone is the paper, the word picker and the guess box: the panel
// gives way to a small card (the round, the word or the blanks, the time, the scores) so the
// corner's big screen stays in view, and mouse look stays on.
//
// The cursor: free while I pick, draw and see my round's end with the mouse (so a solo player
// keeps it between rounds), and while I type a guess; mouse look comes back when that is over.
//
// The panel ticks four times a second only while a round's clock runs.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameEvent, Stroke } from "../../../shared/net";
import { undoStrokes } from "../../../shared/net/games/draw/rules";
import { DRAW_COLOUR_NAMES, DRAW_COLOURS } from "../../../shared/net/games/draw/palette";
import { armMouseLook, releaseMouse } from "../../explore/input";
import { modeStore } from "../../explore/mode";
import { FOCUS_GUESS } from "../gameKeys";
import { exitDrawCorner, onGameEvent, useGames } from "../gameStore";
import type { HudProps } from "../types";
import "./draw.css";
import { cutPieces, drawerLine, drawGame, type LiveStroke, leaderboard, namesOf, paintStroke, paintStrokes, timeLeft } from "./paint";

const BATCH_MS = 100;
const FEED_MAX = 6;

type FeedLine = { id: number; text: string; kind: "guess" | "got" | "close" | "me" };

/** The clock's seconds, ticking 4 times a second only while `live`. */
function useNow(live: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [live]);
  return now;
}

/** The guess feed, from the room's events, cleared each round. */
function useFeed(me: string, round: number): FeedLine[] {
  const [lines, setLines] = useState<FeedLine[]>([]);
  const n = useRef(0);
  useEffect(() => setLines([]), [round]);
  useEffect(
    () =>
      onGameEvent("draw", (ev: GameEvent) => {
        const e = ev as { k: string; who?: string; name?: string; text?: string; points?: number };
        let line: FeedLine | null = null;
        if (e.k === "guess" && e.text) line = { id: ++n.current, text: `${e.who === me ? "You" : e.name || "Someone"}: ${e.text}`, kind: e.who === me ? "me" : "guess" };
        else if (e.k === "got") line = { id: ++n.current, text: e.who === me ? `You got it, +${e.points ?? 0}` : `${e.name || "Someone"} got it`, kind: "got" };
        else if (e.k === "close") line = { id: ++n.current, text: "Close!", kind: "close" };
        if (line) setLines((was) => [...was, line!].slice(-FEED_MAX));
      }),
    [me],
  );
  return lines;
}

function Paper({ strokes, version, drawer, send }: { strokes: Stroke[]; version: number; drawer: boolean; send: HudProps["send"] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [colour, setColour] = useState(0);
  const [size, setSize] = useState<0 | 1>(0);
  const [eraser, setEraser] = useState(false);
  const live = useRef<LiveStroke | null>(null);
  /** Pieces sent and not back from the room yet. */
  const pending = useRef<Stroke[]>([]);
  const shown = useRef<Stroke[]>(strokes);
  shown.current = strokes;

  const px = () => canvas.current?.width ?? 0;

  const redraw = useCallback(() => {
    const c = canvas.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    paintStrokes(g, 0, 0, c.width, [...shown.current, ...pending.current]);
    const l = live.current;
    if (l && l.p.length > l.sent) paintStroke(g, 0, 0, c.width, { c: l.c, w: l.w, p: l.p.slice(Math.max(0, l.sent - 2)) });
  }, []);

  // The room sent strokes back: drop the pending pieces it now has.
  useEffect(() => {
    if (pending.current.length) {
      const back = new Set(strokes.slice(-64).map((s) => JSON.stringify(s)));
      pending.current = pending.current.filter((s) => !back.has(JSON.stringify(s)));
    }
    redraw();
  }, [version, strokes, redraw]);

  // Square, at the screen's pixel density.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const fit = () => {
      const w = Math.max(1, Math.round(c.clientWidth * (window.devicePixelRatio || 1)));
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

  const flush = useCallback(() => {
    const l = live.current;
    if (!l) return;
    const out = cutPieces(l);
    if (!out.length) return;
    pending.current.push(...out);
    for (const piece of out) send({ k: "strokes", s: [piece] });
  }, [send]);

  useEffect(() => {
    if (!drawer) {
      live.current = null;
      pending.current = [];
      return;
    }
    const t = setInterval(flush, BATCH_MS);
    return () => clearInterval(t);
  }, [drawer, flush]);

  const at = (e: React.PointerEvent): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    const k = 1000 / Math.max(1, r.width);
    return [Math.max(0, Math.min(1000, Math.round((e.clientX - r.left) * k))), Math.max(0, Math.min(1000, Math.round((e.clientY - r.top) * k)))];
  };
  const onDown = (e: React.PointerEvent) => {
    if (!drawer || e.button !== 0) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    live.current = { c: eraser ? -1 : colour, w: size, p: at(e), sent: 0, started: false };
    const g = canvas.current?.getContext("2d");
    if (g) paintStroke(g, 0, 0, px(), { c: live.current.c, w: live.current.w, p: live.current.p });
  };
  const onMove = (e: React.PointerEvent) => {
    const l = live.current;
    if (!l) return;
    const [x, y] = at(e);
    const n = l.p.length;
    if (Math.abs(l.p[n - 2] - x) + Math.abs(l.p[n - 1] - y) < 4) return;
    l.p.push(x, y);
    const g = canvas.current?.getContext("2d");
    if (g) paintStroke(g, 0, 0, px(), { c: l.c, w: l.w, p: l.p.slice(-4) });
  };
  const onUp = () => {
    if (!live.current) return;
    flush();
    live.current = null;
  };
  const undo = () => {
    onUp();
    // Take it back here at once; the room's undo then lands on the same drawing.
    const all = undoStrokes([...shown.current, ...pending.current]);
    pending.current = all.slice(shown.current.length);
    shown.current = all.slice(0, Math.min(all.length, shown.current.length));
    redraw();
    send({ k: "undo" });
  };
  const wipe = () => {
    onUp();
    pending.current = [];
    shown.current = [];
    redraw();
    send({ k: "clear" });
  };

  return (
    <>
      <canvas
        ref={canvas}
        className="dg-paper"
        data-drawing={drawer || undefined}
        style={{ touchAction: "none" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        aria-label={drawer ? "Drawing paper" : "The drawing"}
      />
      {drawer && (
        <div className="dg-tools">
          <div className="dg-swatches" role="radiogroup" aria-label="Colour">
            {DRAW_COLOURS.map((hex, i) => (
              <button
                key={hex}
                type="button"
                tabIndex={-1}
                className="dg-swatch"
                role="radio"
                aria-checked={!eraser && colour === i}
                aria-label={DRAW_COLOUR_NAMES[i]}
                title={DRAW_COLOUR_NAMES[i]}
                style={{ background: hex }}
                onClick={() => {
                  setColour(i);
                  setEraser(false);
                }}
              />
            ))}
          </div>
          <div className="gm-seg dg-seg" role="radiogroup" aria-label="Brush">
            <button type="button" tabIndex={-1} role="radio" aria-pressed={!eraser && size === 0} aria-checked={!eraser && size === 0} onClick={() => (setSize(0), setEraser(false))}>
              Thin
            </button>
            <button type="button" tabIndex={-1} role="radio" aria-pressed={!eraser && size === 1} aria-checked={!eraser && size === 1} onClick={() => (setSize(1), setEraser(false))}>
              Thick
            </button>
            <button type="button" tabIndex={-1} role="radio" aria-pressed={eraser} aria-checked={eraser} onClick={() => setEraser(true)}>
              Eraser
            </button>
          </div>
          <button type="button" className="gm-btn" tabIndex={-1} onClick={undo}>
            Undo
          </button>
          <button type="button" className="gm-btn" tabIndex={-1} onClick={wipe}>
            Clear
          </button>
        </div>
      )}
    </>
  );
}

/** Mouse look back, when the world is what has the screen. */
const lookAgain = () => {
  if (modeStore.get() === "explore") armMouseLook();
};

function GuessBar({ send, disabled }: { send: HudProps["send"]; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  useEffect(() => {
    const focus = () => {
      releaseMouse();
      input.current?.focus();
    };
    addEventListener(FOCUS_GUESS, focus);
    return () => removeEventListener(FOCUS_GUESS, focus);
  }, []);
  // Got it, or the round ended while typing: the box lets go and mouse look comes back.
  useEffect(() => {
    const el = input.current;
    if (disabled && el && document.activeElement === el) {
      el.blur();
      lookAgain();
    }
  }, [disabled]);
  useEffect(
    () => () => {
      if (input.current && document.activeElement === input.current) lookAgain();
    },
    [],
  );
  const submit = () => {
    const t = text.trim();
    if (!t) return;
    send({ k: "guess", text: t.slice(0, 60) });
    setText("");
  };
  return (
    <div className="dg-guess">
      <input
        ref={input}
        className="dg-guess-input"
        value={text}
        maxLength={60}
        disabled={disabled}
        placeholder={disabled ? "You got it. Wait for the next round" : "Type your guess, then Enter"}
        aria-label="Your guess"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // The world and the Game Room keys never see what is typed here.
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            input.current?.blur();
            lookAgain();
          }
        }}
      />
      <button type="button" className="gm-btn is-primary" tabIndex={-1} disabled={disabled || !text.trim()} onClick={submit}>
        Guess
      </button>
    </div>
  );
}

export function DrawHud({ view, me, send }: HudProps) {
  const { strokes, strokesVersion } = useGames();
  const game = drawGame(view);
  const names = useMemo(() => namesOf(view.seats), [view.seats]);
  const clockRuns = !!game && (game.phase === "choosing" || game.phase === "drawing");
  const now = useNow(clockRuns);
  const feed = useFeed(me, game?.round ?? 0);
  const amDrawer = !!game && game.drawer === me;
  const drawing = amDrawer && game?.phase === "drawing";
  const playing = !!game && game.players.includes(me);
  const padOn = view.pads.includes(me);

  // Picking a word and drawing with the mouse need the cursor, through my round's end (a solo
  // player draws again next); mouse look comes back when someone else draws, or the phone does.
  const needsCursor = !padOn && amDrawer && (game?.phase === "choosing" || game?.phase === "drawing" || game?.phase === "reveal");
  useEffect(() => {
    if (!needsCursor) return;
    releaseMouse(true);
    return lookAgain;
  }, [needsCursor]);

  if (!game) return null;
  const rows = leaderboard(game, names);
  const t = timeLeft(game, now);

  if (padOn && game.phase !== "over") return <PhoneCard game={game} names={names} me={me} rows={rows} secs={clockRuns ? t.secs : null} gone={clockRuns ? t.gone : 1} />;

  if (game.phase === "over") {
    const top = rows.slice(0, 3);
    return (
      <div className="gm-card dg-panel dg-end" role="dialog" aria-label="Draw & guess, game over">
        <span className="gm-kicker">Draw & guess · Game over</span>
        <ol className="dg-podium">
          {top.map((r, i) => (
            <li key={r.id} data-first={i === 0 || undefined}>
              <span className="dg-place">{i === 0 ? "First" : i === 1 ? "Second" : "Third"}</span>
              <strong>{r.id === me ? "You" : r.name}</strong>
              <span>{r.points} points</span>
            </li>
          ))}
        </ol>
        {rows.length > 3 && <Board rows={rows.slice(3)} me={me} />}
      </div>
    );
  }

  const got = game.got.includes(me);
  return (
    <div className="gm-card dg-panel" role="region" aria-label="Draw & guess">
      <div className="dg-head">
        <span className="gm-kicker">
          Round {game.round} of {game.rounds}
        </span>
        <strong className="dg-who">{game.phase === "reveal" ? "Round over" : drawerLine(game, names, me)}</strong>
        {clockRuns && <span className="dg-time">{t.secs} s left</span>}
        <ExitButton />
      </div>
      <div className="dg-bar" aria-hidden="true">
        <span style={{ width: `${Math.round((clockRuns ? 1 - t.gone : 0) * 100)}%` }} />
      </div>
      <div className="dg-body">
        <div className="dg-left">
          {amDrawer && game.phase === "choosing" && game.choices ? (
            <div className="dg-choose">
              <strong>Pick a word to draw</strong>
              <div className="dg-words">
                {game.choices.map((w, i) => (
                  <button key={w} type="button" className="gm-btn" tabIndex={-1} onClick={() => send({ k: "pick", i })}>
                    {w}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <Paper strokes={strokes} version={strokesVersion} drawer={drawing} send={send} />
          )}
        </div>
        <div className="dg-side">
          <Board rows={rows} me={me} small roundPoints={game.phase === "reveal" ? game.roundPoints : null} />
          {game.phase !== "reveal" && feed.length > 0 && (
            <ul className="dg-feed" aria-live="polite">
              {feed.map((l) => (
                <li key={l.id} data-kind={l.kind}>
                  {l.text}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {game.phase === "reveal" ? (
        <p className="dg-reveal">
          The word was <strong>{game.word}</strong>
        </p>
      ) : (
        <p className="dg-blanks" aria-label="The word's letters">
          {amDrawer && game.word ? game.word : game.blanks || " "}
        </p>
      )}
      {drawing && padOn && <p className="gm-quiet dg-note">Drawing on your phone. The mouse works here too.</p>}
      {!amDrawer && game.phase === "drawing" && (playing ? <GuessBar send={send} disabled={got} /> : <p className="gm-quiet dg-note">You join at the next round.</p>)}
      {!amDrawer && game.phase === "choosing" && <p className="gm-quiet dg-note">{playing ? "The drawing starts when a word is picked." : "You join at the next round."}</p>}
    </div>
  );
}

/** Out of the game: a step out of the corner (walking out does the same). */
function ExitButton() {
  return (
    <button type="button" className="gm-btn dg-exit" tabIndex={-1} onClick={exitDrawCorner}>
      Exit
    </button>
  );
}

/** My phone plays: the round in a small card, the big screen left in view. */
function PhoneCard({ game, names, me, rows, secs, gone }: { game: NonNullable<ReturnType<typeof drawGame>>; names: Map<string, string>; me: string; rows: ReturnType<typeof leaderboard>; secs: number | null; gone: number }) {
  const amDrawer = game.drawer === me;
  const drawer = names.get(game.drawer) ?? "Someone";
  const line =
    game.phase === "reveal"
      ? `The word was ${game.word ?? ""}`
      : amDrawer
        ? game.phase === "choosing"
          ? "Pick a word on your phone"
          : `Draw on your phone: ${game.word ?? ""}`
        : game.phase === "choosing"
          ? `${drawer} is picking a word`
          : game.got.includes(me)
            ? "You got it"
            : `${drawer} is drawing. Guess on your phone`;
  return (
    <div className="gm-card dg-phone" role="region" aria-label="Draw & guess">
      <div className="dg-head">
        <span className="gm-kicker">
          Round {game.round} of {game.rounds} · On your phone
        </span>
        {secs !== null && <span className="dg-time">{secs} s left</span>}
        <ExitButton />
      </div>
      <div className="dg-bar" aria-hidden="true">
        <span style={{ width: `${Math.round((1 - gone) * 100)}%` }} />
      </div>
      <strong className="dg-phone-line">{line}</strong>
      {!amDrawer && game.phase === "drawing" && game.blanks && <p className="dg-blanks">{game.blanks}</p>}
      <Board rows={rows} me={me} small roundPoints={game.phase === "reveal" ? game.roundPoints : null} />
    </div>
  );
}

function Board({ rows, me, small, roundPoints }: { rows: ReturnType<typeof leaderboard>; me: string; small?: boolean; roundPoints?: Record<string, number> | null }) {
  return (
    <ol className="dg-board" data-small={small || undefined} aria-label="Leaderboard">
      {rows.map((r) => (
        <li key={r.id} data-me={r.id === me || undefined}>
          <span className="dg-rank">{r.rank}</span>
          <span className="dg-name">{r.id === me ? "You" : r.name}</span>
          {r.drawer && !roundPoints && <span className="dg-mark">drawing</span>}
          {r.got && !roundPoints && <span className="dg-mark is-got">got it</span>}
          <span className="dg-pts">{roundPoints ? `+${roundPoints[r.id] ?? 0}` : r.points}</span>
        </li>
      ))}
    </ol>
  );
}
