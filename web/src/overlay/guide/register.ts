// The guide feature (see ../features.ts): shapes on the screen from `guide`, in steps with the
// voice. Messages come from two doors, the Live socket (`companion.guide*`, through bus.ts) and the
// app (`companion.anchors`, clicks, Esc, app switch). A browser with `?guide` plays a demo.

import { createElement } from "react";
import type { Feature, FeatureContext } from "../features";
import { onGuideMessage } from "./bus";
import { GuideLayer } from "./GuideLayer";
import { createGuideStore, type GuideStore } from "./store";

export function createGuideFeature(store: GuideStore, sendRef: { send?: FeatureContext["send"] }): Feature {
  return {
    id: "guide",
    start(ctx: FeatureContext) {
      sendRef.send = ctx.send;
      const offApp = ctx.subscribe((m) => store.handle(m));
      const offBus = onGuideMessage((m) => store.handle(m));
      return () => {
        offApp();
        offBus();
        store.dispose();
        sendRef.send = undefined;
      };
    },
    View: () => createElement(GuideLayer, { store }),
  };
}

const sendRef: { send?: FeatureContext["send"] } = {};
export const store = createGuideStore((m) => sendRef.send?.(m));
const guide: Feature = createGuideFeature(store, sendRef);

// `?guide` in a browser: a demo guide over a made-up app (no app to ask for anchors).
const params = typeof location === "undefined" ? null : new URLSearchParams(location.search);
if (params?.has("guide") && !window.webkit?.messageHandlers?.polly) {
  // After the page has mounted (React's StrictMode starts and stops features once, which clears a guide).
  setTimeout(() => void import("./demo").then((d) => d.playGuideDemo(store, params.get("guide") ?? "")), 800);
}

export default guide;
