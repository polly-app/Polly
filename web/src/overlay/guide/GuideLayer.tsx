import { createElement as h, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import "./guide.css";
import { Pointer } from "./Pointer";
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
 * the only clickable part is the "Next" chip in walk mode, and every other pixel passes through.
 */
export function GuideLayer({ store }: { store: GuideStore }): ReactNode {
  const view = useSyncExternalStore(store.subscribe, store.get, store.get);
  const page = usePage();
  if (!view.active) return null;
  return h(
    "div",
    { className: "cp-guide" },
    h("div", { className: "cp-guide-open", "data-hit": true }),
    h(
      "svg",
      { className: "cp-guide-svg", "aria-hidden": true, width: page.w, height: page.h, viewBox: `0 0 ${page.w} ${page.h}` },
      view.items.map((it, i) => [h(ShapeSvg, { key: `s${i}`, ...it, page, index: i }), h(Pointer, { key: `p${i}`, ...it, page })]),
    ),
    view.items.map((it, i) => h(Chip, { key: `c${i}`, ...it, page, index: i })),
    view.note && h("div", { className: "cp-guide-note" }, view.note),
    view.walk &&
      h(
        "button",
        { className: "cp-guide-next pf-btn-soft", "data-hit": true, onClick: () => store.handle({ type: "companion.guide.next" }), "aria-label": "Next step" },
        "Next",
      ),
    h(ProgressBar, { value: view.progress }),
  );
}
