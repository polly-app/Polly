import { brand } from "../../shared/brand";
import type { CaptionLine } from "../live/captions";
import { PixelCanvas } from "./PixelCanvas";
import { SPIN_CELLS } from "./pixels";

/** A running step: one lit cell runs round a 3x3 square, with a dithered tail. */
function Spinner() {
  return (
    <PixelCanvas
      className="cp-step-spin"
      w={3}
      h={3}
      cell={3}
      fps={12}
      running
      draw={(paint, t) => {
        const head = Math.floor(t * 12) % SPIN_CELLS.length;
        for (let i = 0; i < 3; i++) {
          const [x, y] = SPIN_CELLS[(head - i + SPIN_CELLS.length) % SPIN_CELLS.length];
          paint(x, y, i === 0 ? brand.white : i === 1 ? brand.lilac : brand.purple);
        }
      }}
    />
  );
}

/** Polly's words: each new word fades up as it arrives (spans keep their index, so old words stay put). */
function Words({ text }: { text: string }) {
  const words = text.split(/(\s+)/);
  return (
    <>
      {words.map((w, i) => (/\s+/.test(w) ? w : <span key={i} className="cp-w">{w}</span>))}
    </>
  );
}

/**
 * The caption lines of a turn. You: a quiet quoted line. Polly: large white text, word by word.
 * Steps (what the brain is doing): one-line rows, a pixel spinner on the one running and a tick on
 * the ones done.
 */
export function StepRows({ lines, thinking = false }: { lines: readonly CaptionLine[]; thinking?: boolean }) {
  const lastStep = lines.reduce((at, l, i) => (l.role === "step" ? i : at), -1);
  return (
    <ol className="cp-rows">
      {lines.map((l, i) => {
        const running = l.role === "step" && thinking && i === lastStep;
        return (
          <li key={i} className={`cp-row cp-row-${l.role}${running ? " is-running" : ""}`}>
            {l.role === "step" && (running ? <Spinner /> : <span className="cp-step-done" aria-hidden="true" />)}
            <span className="cp-row-text">{l.role === "polly" ? <Words text={l.text} /> : l.text}</span>
          </li>
        );
      })}
    </ol>
  );
}
