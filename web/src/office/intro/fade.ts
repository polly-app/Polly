// The dip to black between the title screen's shots. The cinematic (inside the canvas) writes it
// every frame; the menu (DOM) owns the element. A plain style write: no React render per frame.

let el: HTMLElement | null = null;
let last = -1;

export const introFade = {
  attach(next: HTMLElement | null) {
    el = next;
    last = -1;
  },
  set(opacity: number) {
    const v = Math.round(opacity * 100) / 100;
    if (!el || v === last) return;
    last = v;
    el.style.opacity = String(v);
  },
};
