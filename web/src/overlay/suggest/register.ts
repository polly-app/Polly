// Proactive suggestions in the overlay (M12, requirement 7): the card (To-do, Draft reply,
// Summarise), its buttons, "Don't show these", and the to-do list. Cards arrive as
// `companion.suggest` messages from the app (the backend sends them over the native socket); a
// press posts `companion.suggest.action` and the app passes it on. See `store.ts`.

import { createElement } from "react";
import type { Feature, FeatureContext } from "../features";
import { SuggestLayer } from "./Cards";
import "./suggest.css";
import { createSuggestStore, type SuggestStore } from "./store";

const copyText = (text: string) => void navigator.clipboard?.writeText(text).catch(() => undefined);

export function createSuggestFeature(make: (ctx: FeatureContext) => SuggestStore = (ctx) => createSuggestStore({ send: ctx.send, copy: copyText })): Feature {
  let store: SuggestStore | null = null;
  return {
    id: "suggest",
    start(ctx: FeatureContext) {
      const s = (store = make(ctx));
      const off = ctx.subscribe((msg) => s.handle(msg));
      s.start();
      return () => {
        off();
        s.dispose();
        store = null;
      };
    },
    View() {
      return store ? createElement(SuggestLayer, { store }) : null;
    },
  };
}

const suggest: Feature = createSuggestFeature();
export default suggest;
