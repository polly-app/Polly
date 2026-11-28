// The ink feature (see ../features.ts): the user's marks while Control + Fn is held (store.ts). A
// browser with `?ink` draws a demo stroke.

import { createElement } from "react";
import type { Feature } from "../features";
import { InkLayer } from "./InkLayer";
import { createInkStore } from "./store";
import "./ink.css";

export const store = createInkStore();

const ink: Feature = {
  id: "ink",
  start(ctx) {
    const off = ctx.subscribe((m) => store.handle(m));
    return () => {
      off();
      store.dispose();
    };
  },
  View: () => createElement(InkLayer, { store }),
};

// `?ink` in a browser: a loop drawn round the middle of the page, then let go.
const params = typeof location === "undefined" ? null : new URLSearchParams(location.search);
if (params?.has("ink") && !window.webkit?.messageHandlers?.polly) {
  setTimeout(() => {
    const cx = innerWidth * 0.5;
    const cy = innerHeight * 0.55;
    store.handle({ type: "companion.ink", action: "start" });
    const points = Array.from({ length: 64 }, (_, i) => {
      const a = -0.6 + (i / 63) * Math.PI * 2.15;
      return { x: cx + Math.cos(a) * (150 + i * 0.6), y: cy + Math.sin(a) * 78, s: 0 };
    });
    let at = 0;
    const step = setInterval(() => {
      store.handle({ type: "companion.ink", action: "points", points: points.slice(at, at + 4) });
      at += 4;
      if (at >= points.length) {
        clearInterval(step);
        if (params.get("ink") !== "live") store.handle({ type: "companion.ink", action: "end", marked: true });
      }
    }, 30);
  }, 800);
}

export default ink;
