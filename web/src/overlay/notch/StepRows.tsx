import type { CaptionLine } from "../live/captions";

/**
 * The caption lines of a turn. You: a quiet line, right. Polly: full-width white text. Steps (what
 * the brain is doing): dense one-line rows. M6 and M10 feed more step kinds through the same rows.
 */
export function StepRows({ lines }: { lines: readonly CaptionLine[] }) {
  return (
    <ol className="cp-rows">
      {lines.map((l, i) => (
        <li key={i} className={`cp-row cp-row-${l.role}`}>
          {l.role === "step" && <span className="cp-step-mark" aria-hidden="true" />}
          <span className="cp-row-text">{l.text}</span>
        </li>
      ))}
    </ol>
  );
}
