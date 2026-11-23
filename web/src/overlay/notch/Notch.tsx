import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { levelCells } from "./dither";
import { barVisible, bodyOpen, WORDS, type NotchState } from "./reducer";
import { barRect, dissolveMask, DISSOLVE_STEPS, DISSOLVE_STEP_MS, FOLD_MS, foldedInset, type Size } from "./shape";
import { StepRows } from "./StepRows";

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

/**
 * The 4x4 Bayer dissolve of a part's edge while it grows or folds: a mask that fills in over four
 * short steps (reversed on the way out). No timers once it is done, so idle costs nothing.
 */
function useDissolve(on: boolean): CSSProperties | undefined {
  const [step, setStep] = useState<number | null>(null);
  useEffect(() => {
    if (reducedMotion()) return setStep(null);
    const order = on ? DISSOLVE_STEPS.map((_, i) => i) : DISSOLVE_STEPS.map((_, i) => DISSOLVE_STEPS.length - 1 - i);
    let i = 0;
    setStep(order[0]);
    const id = setInterval(() => {
      i++;
      if (i >= order.length) {
        clearInterval(id);
        setStep(null);
      } else setStep(order[i]);
    }, DISSOLVE_STEP_MS);
    return () => clearInterval(id);
  }, [on]);
  if (step === null) return undefined;
  return { maskImage: dissolveMask(DISSOLVE_STEPS[step]), maskSize: "4px 4px", imageRendering: "pixelated" };
}

function LevelBar({ level }: { level: number }) {
  return (
    <div className="cp-level" aria-hidden="true">
      {levelCells(level, 24).map((on, i) => (
        <i key={i} className={on ? "cp-cell cp-cell-on" : "cp-cell"} />
      ))}
    </div>
  );
}

function Bar({ leaving, style, word, onFold }: { leaving: boolean; style: CSSProperties; word: string; onFold(): void }) {
  const dissolve = useDissolve(!leaving);
  return (
    <button
      type="button"
      className={`cp-bar${leaving ? " is-leaving" : ""}`}
      data-hit
      style={{ ...style, ...dissolve }}
      onClick={onFold}
      aria-label={word ? `Polly: ${word}. Fold` : "Polly"}
    >
      <img className="cp-parrot" src="./companion/parrot.png" alt="" width={24} height={24} />
      <span className="cp-word" key={word}>
        {word}
      </span>
    </button>
  );
}

function Body({ leaving, children }: { leaving: boolean; children: ReactNode }) {
  const dissolve = useDissolve(!leaving);
  return (
    <div className={`cp-body${leaving ? " is-leaving" : ""}`} data-hit style={dissolve} role="status" aria-live="polite">
      {children}
    </div>
  );
}

/**
 * The notch shape: a black bar the width of the notch plus a wing each side (the parrot, the one
 * word), and under it a body of caption lines. Idle draws nothing. The shape is a clip that grows
 * out of the notch with a spring; `onFold` is the user closing the body.
 */
export function Notch({ state, notch, viewportW, onFold }: { state: NotchState; notch: Size; viewportW: number; onFold(): void }) {
  const bar = useLeaving(barVisible(state), FOLD_MS);
  const body = useLeaving(bodyOpen(state) && barVisible(state), FOLD_MS);
  // Idle: just the notch, flat black, so it meets the hardware notch (a pill on a display with none).
  // Not a hit part: every click passes through it.
  if (!bar.mounted) return <div className="cp-idle" style={{ width: notch.w, height: notch.h }} />;

  const rect = barRect(notch, viewportW);
  const inset = foldedInset(notch, viewportW);
  const barStyle = {
    width: rect.w,
    height: rect.h,
    "--fold-l": `${inset.left}px`,
    "--fold-r": `${inset.right}px`,
  } as CSSProperties;
  const word = WORDS[state.phase];
  const { captions } = state;

  return (
    <div className="cp-notch" data-phase={state.phase}>
      <Bar leaving={bar.leaving} style={barStyle} word={word} onFold={onFold} />
      {body.mounted && (
        <Body leaving={body.leaving}>
          {state.phase === "listening" && <LevelBar level={state.level} />}
          <StepRows lines={captions.lines} />
          {captions.error && <p className="cp-error">{captions.error}</p>}
        </Body>
      )}
    </div>
  );
}
