// The browser demo (`?guide`, `?guide=walk`): a made-up app window with three buttons, and a
// three-step guide over it. It answers its own anchors, as the Mac app would. Dev only.

import type { GuideStore } from "./store";

const MOCK = { x: 160, y: 120, w: 720, h: 420 };
const BUTTONS = [
  { id: "e2", label: "Save", x: 560, y: 150, w: 90, h: 34 },
  { id: "e3", label: "Share", x: 660, y: 150, w: 90, h: 34 },
  { id: "e4", label: "Mixer", x: 200, y: 420, w: 110, h: 34 },
];

function build(): HTMLElement {
  const root = document.createElement("div");
  root.className = "cp-demo-window";
  Object.assign(root.style, { left: `${MOCK.x}px`, top: `${MOCK.y}px`, width: `${MOCK.w}px`, height: `${MOCK.h}px` });
  for (const b of BUTTONS) {
    const el = document.createElement("div");
    el.className = "cp-demo-button";
    el.textContent = b.label;
    Object.assign(el.style, { left: `${b.x - MOCK.x}px`, top: `${b.y - MOCK.y}px`, width: `${b.w}px`, height: `${b.h}px` });
    root.append(el);
  }
  document.body.append(root);
  return root;
}

export function playGuideDemo(store: GuideStore, mode: string): () => void {
  const root = build();
  const frames = Object.fromEntries(BUTTONS.map((b) => [b.id, [b.x, b.y, b.w, b.h]]));
  const anchors = () => store.handle({ type: "companion.anchors", origin: [0, 0], frames, window: [MOCK.x, MOCK.y, MOCK.w, MOCK.h], app: "demo" });
  const timer = setInterval(anchors, 100);
  const click = (e: MouseEvent) => store.handle({ type: "companion.guide.click", x: e.clientX, y: e.clientY });
  addEventListener("pointerdown", click);
  const keys = (e: KeyboardEvent) => e.code === "Escape" && store.handle({ type: "companion.guide.esc" });
  addEventListener("keydown", keys);
  store.handle({
    type: "companion.guide",
    guide: {
      mode: mode === "walk" ? "walk" : "show",
      frame: { x: MOCK.x, y: MOCK.y, w: MOCK.w, h: MOCK.h },
      steps: [
        { say: "First, find the Save button up here.", shapes: [{ kind: "ring", at: { el: "e2" } }, { kind: "label", at: { el: "e2" }, text: "Save" }] },
        { say: "Then share it with the person you want.", shapes: [{ kind: "box", at: { el: "e3" } }, { kind: "arrow", at: { x: 880, y: 150 }, to: { el: "e3" } }, { kind: "badge", at: { el: "e3" }, n: 2 }] },
        { say: "The mixer is down here, at the bottom left.", shapes: [{ kind: "pointer", at: { x: 160, y: 790 } }, { kind: "circle", at: { x: 160, y: 790 } }, { kind: "label", at: { x: 160, y: 790 }, text: "Mixer" }] },
      ],
    },
  });
  return () => {
    clearInterval(timer);
    removeEventListener("pointerdown", click);
    removeEventListener("keydown", keys);
    root.remove();
  };
}
