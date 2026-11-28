import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { speakLevel } from "../live/speakLevel";
import { PixelCanvas } from "./PixelCanvas";
import { drawGlyph, drawMascot, GLYPH, MASCOT } from "./pixels";
import { barVisible, bodyOpen, WORDS, type NotchState } from "./reducer";
import { barRect, BODY_W, FOLD_MS, type Size } from "./shape";
import { StepRows } from "./StepRows";
import { Waveform } from "./Waveform";

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Mounted while visible, and for `ms` after it stops being visible (so a fold can play). */
export function useLeaving(visible: boolean, ms: number) {
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) return setMounted(true);
    const t = setTimeout(() => setMounted(false), reducedMotion() ? 0 : ms);
    return () => clearTimeout(t);
  }, [visible, ms]);
  return { mounted: mounted || visible, leaving: mounted && !visible };
}

/** The natural height of an element's content, kept current with a ResizeObserver. */
function useContentHeight() {
  const [h, setH] = useState(0);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLElement | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    setH(el.scrollHeight);
    if (typeof ResizeObserver === "undefined") return;
    ro.current = new ResizeObserver(() => setH(el.scrollHeight));
    ro.current.observe(el);
  }, []);
  return { ref, h };
}

/**
 * The island: one black shape that grows out of the notch. The bar row keeps the notch's height,
 * with Polly's visor on the left wing and the phase (a word and its pixel glyph) on the right; the
 * body under it (the voice, the captions, the steps) widens and lengthens the same shape, like the
 * notch itself stretching. Idle, it is the flat notch and nothing runs. Clicking it folds the body.
 */
export function Notch({ state, notch, viewportW, onFold }: { state: NotchState; notch: Size; viewportW: number; onFold(): void }) {
  const show = barVisible(state);
  const island = useLeaving(show, FOLD_MS);
  const open = show && bodyOpen(state);
  const content = useContentHeight();
  // The first frame after mounting draws the notch's own size, so the growth has a start.
  const [grown, setGrown] = useState(false);
  useLayoutEffect(() => {
    if (!island.mounted) return setGrown(false);
    if (island.leaving) return setGrown(false);
    // Two frames' time (a timer: the panel may still count as hidden behind the notch).
    const id = setTimeout(() => setGrown(true), 34);
    return () => clearTimeout(id);
  }, [island.mounted, island.leaving]);

  const levelRef = useRef(0);
  levelRef.current = state.level;

  if (!island.mounted) return <div className="cp-idle" style={{ width: notch.w, height: notch.h }} />;

  const bar = barRect(notch, viewportW);
  const wide = Math.min(Math.max(bar.w, BODY_W), viewportW - 16);
  const width = !grown ? notch.w : open ? wide : bar.w;
  const height = !grown ? notch.h : open ? notch.h + content.h : notch.h;
  const phase = state.phase;
  const error = state.captions.error;
  const word = error && phase === "idle" ? "Problem" : WORDS[phase];
  const animating = phase !== "idle";
  // Speaking with no audio level yet (between chunks, or a page with no sound): a gentle stand-in
  // swing, so the meter never goes dead mid-sentence.
  const glyphLevel = () => (phase === "speaking" ? Math.max(speakLevel(), 0.32 + 0.18 * Math.sin(performance.now() / 160)) : levelRef.current);

  return (
    <div className="cp-island-wrap">
      <div
        className={`cp-island${island.leaving ? " is-leaving" : ""}${open && grown ? " is-open" : ""}`}
        data-hit
        data-phase={error && phase === "idle" ? "error" : phase}
        style={{ width, height, "--notch-w": `${notch.w}px`, "--notch-h": `${notch.h}px` } as CSSProperties}
        role="status"
        aria-live="polite"
        aria-label={word ? `Polly: ${word}` : "Polly"}
        onClick={onFold}
      >
        <span className="cp-ear cp-ear-l" aria-hidden="true" />
        <span className="cp-ear cp-ear-r" aria-hidden="true" />
        <div className="cp-bar-row" style={{ height: notch.h }}>
          <div className="cp-wing cp-wing-l">
            <PixelCanvas className="cp-mascot" w={MASCOT.w} h={MASCOT.h} cell={2} fps={12} running={animating} tag={phase} draw={(p, t) => drawMascot(p, phase, t)} />
          </div>
          <div className="cp-gap" style={{ width: notch.w }} />
          <div className="cp-wing cp-wing-r">
            <span className="cp-word" key={word}>
              {word}
            </span>
            {animating ? (
              <PixelCanvas className="cp-glyph" w={GLYPH.w} h={GLYPH.h} cell={2} fps={phase === "thinking" ? 14 : 18} running tag={phase} draw={(p, t) => drawGlyph(p, phase, t, glyphLevel())} />
            ) : (
              error && <span className="cp-alert" aria-hidden="true" />
            )}
          </div>
        </div>
        <div className="cp-content" ref={content.ref}>
          {open && (
            <div className="cp-content-in">
              {state.armed && (
                <p className="cp-esc-hint" role="status">
                  Press <kbd>esc</kbd> again to stop
                </p>
              )}
              {phase === "listening" && <Waveform levelRef={levelRef} empty={!state.captions.lines.some((l) => l.role === "user")} />}
              <StepRows lines={state.captions.lines} thinking={phase === "thinking"} />
              {error && <p className="cp-error">{error}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
