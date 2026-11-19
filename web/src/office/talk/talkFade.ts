// The dip to black of the talk scene: a full-window layer (TalkLayer owns the element) whose
// opacity the director writes every frame it changes. A plain style write, no React render.

let el: HTMLElement | null = null;
let value = 0;

export const talkFade = {
  attach(e: HTMLElement | null) {
    el = e;
    if (el) el.style.opacity = String(value);
  },
  set(v: number) {
    if (v === value) return;
    value = v;
    if (el) {
      el.style.opacity = v.toFixed(3);
      el.style.visibility = v > 0 ? "visible" : "hidden";
    }
  },
};
