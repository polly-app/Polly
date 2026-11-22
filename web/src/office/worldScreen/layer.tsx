// The page layer that live screen HTML sits in (ScreenHtml.tsx): a box over the same area as the 3D
// canvas, placed before it in the page so the canvas draws on top. The HTML shows only where a
// screen's plane cuts a clear hole in the canvas, so anything in front of the screen in the world
// (a person, a desk) still hides it.

import { useSyncExternalStore } from "react";
import "./worldScreen.css";

let layer: HTMLDivElement | null = null;
const listeners = new Set<() => void>();

export const worldScreenLayer = {
  get: () => layer,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

const setLayer = (el: HTMLDivElement | null) => {
  if (el === layer) return;
  layer = el;
  listeners.forEach((l) => l());
};

export const useWorldScreenLayer = (): HTMLDivElement | null => useSyncExternalStore(worldScreenLayer.subscribe, worldScreenLayer.get);

/** Put this right before the 3D canvas, in the same positioned box. */
export function WorldScreenLayer() {
  return <div className="world-screens" ref={setLayer} aria-hidden />;
}
