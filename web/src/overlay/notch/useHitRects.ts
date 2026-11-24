import { useEffect } from "react";
import type { BridgeMessage } from "../../shared/bridge";
import { computeHitRects, createHitRectReporter, type Rect } from "./hitRects";

/** The visible parts: every `[data-hit]` element that is not folding away. */
export function measureParts(root: ParentNode = document): Rect[] {
  return [...root.querySelectorAll<HTMLElement>("[data-hit]:not(.is-leaving)")].map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
}

/**
 * Tells the app where the clickable parts are (`overlay.hitRects`, only on change) and whether the
 * panel should be grown (`companion.setOpen`: true while any part is on the page, even one that
 * is folding away; false once none is). Re-measures when the page changes, never on a timer.
 */
export function useHitRects(send: (msg: BridgeMessage) => void) {
  useEffect(() => {
    const report = createHitRectReporter(send);
    let open: boolean | null = null;
    let queued = false;
    const run = () => {
      queued = false;
      report(computeHitRects(measureParts(), { w: innerWidth, h: innerHeight }));
      const now = document.querySelector("[data-hit]") !== null;
      if (now !== open) {
        open = now;
        send({ type: "companion.setOpen", open: now });
      }
    };
    const schedule = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(run);
    };
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style"] });
    addEventListener("resize", schedule);
    run();
    return () => {
      mo.disconnect();
      removeEventListener("resize", schedule);
    };
  }, [send]);
}
