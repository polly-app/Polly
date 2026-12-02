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
 * is folding away, or anything marked `data-show`, which is drawn but never clicked; false once
 * none is). Re-measures when the page changes, never on a timer.
 */
export function useHitRects(send: (msg: BridgeMessage) => void) {
  useEffect(() => {
    const report = createHitRectReporter(send);
    let open: boolean | null = null;
    let queued = false;
    const run = () => {
      queued = false;
      report(computeHitRects(measureParts(), { w: innerWidth, h: innerHeight }));
      // `data-show`: drawn over the display but never clicked (the takeover frame, the Fill orbit).
      const now = document.querySelector("[data-hit], [data-show]") !== null;
      if (now !== open) {
        open = now;
        send({ type: "companion.setOpen", open: now });
      }
    };
    // A timer, not a frame: while idle the panel sits behind the hardware notch, macOS counts it
    // as hidden and WebKit stops animation frames, so a frame-timed report would never go out and
    // the panel would never grow.
    const schedule = () => {
      if (queued) return;
      queued = true;
      setTimeout(run, 0);
    };
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style"] });
    addEventListener("resize", schedule);
    // A part that grows with a CSS transition (the island) or a keyframe animation is measured
    // again when it settles: the style change alone measures its first frame.
    document.addEventListener("transitionend", schedule, true);
    document.addEventListener("animationend", schedule, true);
    // And once a little later, for transitions that are interrupted (no transitionend).
    let later: ReturnType<typeof setTimeout> | undefined;
    const settle = new MutationObserver(() => {
      if (later === undefined) later = setTimeout(() => ((later = undefined), schedule()), 520);
    });
    settle.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["style"] });
    run();
    return () => {
      mo.disconnect();
      settle.disconnect();
      clearTimeout(later);
      removeEventListener("resize", schedule);
      document.removeEventListener("transitionend", schedule, true);
      document.removeEventListener("animationend", schedule, true);
    };
  }, [send]);
}
