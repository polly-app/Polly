import { createElement as h, type ReactNode } from "react";

/** A thin bar on the bottom edge of the screen: how far through a multi-step guide. Not clickable. */
export function ProgressBar({ value }: { value: number | null }): ReactNode {
  if (value === null) return null;
  return h("div", { className: "cp-guide-progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(value * 100) }, h("div", { style: { width: `${Math.round(value * 100)}%` } }));
}
