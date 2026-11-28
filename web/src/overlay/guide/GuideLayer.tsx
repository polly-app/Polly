import { createElement as h, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import "./guide.css";
import { Pointer, resetPointer } from "./Pointer";
import { ProgressBar } from "./ProgressBar";
import { Chip, ShapeSvg } from "./Shapes";
import type { GuideStore } from "./store";

const usePage = () => {
  const [page, setPage] = useState({ w: globalThis.innerWidth ?? 0, h: globalThis.innerHeight ?? 0 });
  useEffect(() => {
    const on = () => setPage({ w: innerWidth, h: innerHeight });
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  return page;
};

/**
 * Draws the guide. Nothing is mounted while no guide is shown (so nothing runs). While one is, a
 * zero-size `data-hit` marker keeps the panel open over the whole display without taking any click:
 * the only clickable part is the "Next" button in walk mode, and every other pixel passes through.
 * Under the drawing, a caption bar says the step in words with how far along it is.
 */
export function GuideLayer({ store }: { store: GuideStore }): ReactNode {
  const view = useSyncExternalStore(store.subscribe, store.get, store.get);
  const page = usePage();
  useEffect(() => {
    if (!view.active) resetPointer();
  }, [view.active]);
  if (!view.active) return null;
  const caption = view.note || view.say;
  return h(
    "div",
    { className: "cp-guide" },
    h("div", { className: "cp-guide-open", "data-hit": true }),
    h(
      "svg",
      { className: "cp-guide-svg", "aria-hidden": true, width: page.w, height: page.h, viewBox: `0 0 ${page.w} ${page.h}` },
      view.items.map((it, i) => h(ShapeSvg, { key: `s${view.step}-${i}`, ...it, page, index: i })),
    ),
    view.items.map((it, i) => h(Chip, { key: `c${view.step}-${i}`, ...it, page, index: i })),
    view.items.map((it, i) => h(Pointer, { key: `p${i}`, ...it, page })),
    (caption || view.walk) &&
      h(
        "div",
        { className: `cp-guide-bar${view.walk ? " has-next" : ""}`, "data-hit": view.walk ? true : undefined, role: "status", "aria-live": "polite" },
        view.steps > 1 && h("span", { className: "cp-guide-count" }, `${view.step}/${view.steps}`),
        caption && h("span", { className: `cp-guide-say${view.note ? " is-note" : ""}`, key: `${view.step}${view.note}` }, caption),
        view.walk && h("button", { type: "button", className: "cp-guide-next", onClick: () => store.handle({ type: "companion.guide.next" }), "aria-label": "Next step" }, view.step >= view.steps ? "Done" : "Next"),
      ),
    h(ProgressBar, { value: view.progress, steps: view.steps, step: view.step }),
  );
}
