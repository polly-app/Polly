// Keys for the apps screens. The tablet has no Tab-key focus order (Tab closes it), so these
// screens move focus with the arrows: up, down, left and right go to the nearest control in
// that direction. Enter and Space press it, Delete removes the access in a focused cell, and
// Esc leaves the Access screen or a connection's panel. `Hub.tsx` offers every key press to `appsKey` first.

import { appsUi } from "./appsUi";

export type Box = { x: number; y: number; w: number; h: number };
export type Direction = "up" | "down" | "left" | "right";

const ARROWS: Record<string, Direction> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

/**
 * Which box to go to from `from` in a direction, or -1 when there is none. Pure.
 * Left and right stay in the row (boxes that overlap `from` vertically). Up and down take the
 * nearest row, and in it the box closest to straight above or below.
 */
export function nextIndex(boxes: readonly Box[], from: number, direction: Direction): number {
  const b = boxes[from];
  if (!b) return -1;
  const vertical = direction === "up" || direction === "down";
  const sign = direction === "down" || direction === "right" ? 1 : -1;
  const centre = (x: Box) => (vertical ? x.x + x.w / 2 : x.y + x.h / 2);
  let best = -1;
  let bestScore = Infinity;
  boxes.forEach((c, i) => {
    if (i === from) return;
    // How far past this box's edge the other one starts, along the direction of travel.
    const gap = vertical ? (sign > 0 ? c.y - (b.y + b.h) : b.y - (c.y + c.h)) : sign > 0 ? c.x - (b.x + b.w) : b.x - (c.x + c.w);
    if (gap < -2) return;
    const overlaps = vertical ? c.x < b.x + b.w && b.x < c.x + c.w : c.y < b.y + b.h && b.y < c.y + c.h;
    if (!vertical && !overlaps) return;
    const score = gap * 4 + Math.abs(centre(c) - centre(b)) + (overlaps ? 0 : 10000);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

const isText = (el: Element | null): boolean => !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");

function controls(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), a[href]")].filter((el) => el.offsetParent !== null);
}

/** Handles one key press for the apps screens. True when the key was theirs (and is used up). */
export function appsKey(e: KeyboardEvent, open: boolean, tab: string): boolean {
  if (!open || tab !== "settings" || e.metaKey || e.ctrlKey || e.altKey) return false;
  // The Access screen, when it is open, covers the settings (which stay mounted underneath).
  // A connection's side panel covers the page in the same way.
  const root =
    document.querySelector<HTMLElement>('[data-apps-keys="access"]') ??
    document.querySelector<HTMLElement>('[data-apps-keys="panel"]') ??
    document.querySelector<HTMLElement>("[data-apps-keys]");
  if (!root) return false;
  const take = () => {
    e.preventDefault();
    e.stopImmediatePropagation();
    return true;
  };
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const inside = !!active && root.contains(active);
  const typing = isText(active);

  if (e.code === "Escape") {
    if (root.dataset.appsKeys === "access") appsUi.closeAccess();
    else if (root.dataset.appsKeys === "panel") appsUi.closePanel();
    else return false;
    return take();
  }
  if ((e.code === "Backspace" || e.code === "Delete") && inside && !typing) {
    const remove = active.closest("[data-cell]")?.querySelector<HTMLElement>("[data-remove]");
    if (!remove) return false;
    remove.click();
    return take();
  }
  const direction = ARROWS[e.code];
  if (!direction) return false;
  // In a text field, left and right move the caret; a field outside these screens keeps all four.
  if (typing && (!inside || direction === "left" || direction === "right")) return false;
  const items = controls(root);
  if (items.length === 0) return false;
  if (!inside) {
    if (direction !== "down") return false;
    items[0].focus();
    return take();
  }
  const boxes = items.map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  const next = items[nextIndex(boxes, items.indexOf(active), direction)];
  if (next) {
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  return take();
}
