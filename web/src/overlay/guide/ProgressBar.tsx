import { createElement as h, type ReactNode } from "react";

/**
 * How far through a multi-step guide: one segment a step along the bottom edge, the steps done
 * filled, the current one filling as the step plays. Not clickable.
 */
export function ProgressBar({ value, steps = 0, step = 0 }: { value: number | null; steps?: number; step?: number }): ReactNode {
  if (value === null) return null;
  const n = Math.max(1, steps);
  // Inside the current step: the share of the whole bar past the steps already done.
  const within = Math.min(1, Math.max(0, value * n - (step - 1)));
  return h(
    "div",
    { className: "cp-guide-progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(value * 100) },
    Array.from({ length: n }, (_, i) =>
      h("i", { key: i, className: i < step - 1 ? "is-done" : i === step - 1 ? "is-now" : "" }, i === step - 1 ? h("b", { style: { width: `${Math.round(within * 100)}%` } }) : null),
    ),
  );
}
