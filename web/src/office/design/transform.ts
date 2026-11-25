// Moving, resizing and rotating layers. Pure maths on boxes in a parent's space; the editor turns
// the results into `update` ops.
//
// Resizing works in the node's own axes, so a rotated node resizes along its sides, and keeps the
// point opposite the handle where it was on screen (the centre with Option). Shift keeps the
// ratio. A multi-selection resizes as one axis-aligned box: each layer's centre and size scale
// with it.

import { normalAngle } from "../../shared/design/ops";
import type { DesignDoc, DesignNode, Effect, Op } from "../../shared/design/types";
import { apply, type Box, invert, type Mat, type Point, RAD, rotate } from "./geom";

export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export const HANDLES: readonly Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
export type Mods = { shift: boolean; alt: boolean };

/** -1, 0 or 1 per axis: which sides a handle moves. */
export function handleDir(h: Handle): { hx: -1 | 0 | 1; hy: -1 | 0 | 1 } {
  return { hx: h.includes("w") ? -1 : h.includes("e") ? 1 : 0, hy: h.includes("n") ? -1 : h.includes("s") ? 1 : 0 };
}

/** Where a handle sits on a w x h box (local). */
export function handlePoint(h: Handle, w: number, hgt: number): Point {
  const { hx, hy } = handleDir(h);
  return { x: ((hx + 1) / 2) * w, y: ((hy + 1) / 2) * hgt };
}

/** A local point of a rotated box, in the parent's space. */
export function localToParent(b: Box, rotation: number, p: Point): Point {
  const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const r = apply(rotate(rotation), { x: p.x - b.w / 2, y: p.y - b.h / 2 });
  return { x: c.x + r.x, y: c.y + r.y };
}

export const MIN_SIZE = 1;

/**
 * The box after dragging `handle` from `from` to `to` (both in the parent's space).
 * `start` is the box when the drag began, `rotation` its rotation in degrees.
 */
export function resizeBox(start: Box, rotation: number, handle: Handle, from: Point, to: Point, mods: Mods, minSize = MIN_SIZE): Box {
  const { hx, hy } = handleDir(handle);
  const d = apply(rotate(-rotation), { x: to.x - from.x, y: to.y - from.y });
  const k = mods.alt ? 2 : 1;
  let w = start.w + hx * d.x * k;
  let h = start.h + hy * d.y * k;
  if (mods.shift && start.w > 0 && start.h > 0) {
    const ratio = start.w / start.h;
    if (hx && hy) {
      // Corners follow the pointer along the box's diagonal, so a wide, short box (a line of
      // type) does not jump when the pointer drifts a little up or down.
      const k = (w * start.w + h * start.h) / (start.w * start.w + start.h * start.h);
      w = start.w * k;
      h = start.h * k;
    } else if (hx) h = w / ratio;
    else if (hy) w = h * ratio;
  }
  w = Math.max(minSize, w);
  h = Math.max(minSize, h);
  // The fixed point: the opposite side (or the centre with Option; an edge handle with Shift keeps
  // the other axis centred).
  const fx = mods.alt ? 0.5 : hx === 1 ? 0 : hx === -1 ? 1 : 0.5;
  const fy = mods.alt ? 0.5 : hy === 1 ? 0 : hy === -1 ? 1 : 0.5;
  const anchor = localToParent(start, rotation, { x: fx * start.w, y: fy * start.h });
  const off = apply(rotate(rotation), { x: fx * w - w / 2, y: fy * h - h / 2 });
  return { x: anchor.x - off.x - w / 2, y: anchor.y - off.y - h / 2, w, h };
}

/** The rotation after dragging from `from` to `to` around `centre`; Shift snaps to 15 degrees. */
export function rotateAngle(startRotation: number, centre: Point, from: Point, to: Point, snap: boolean): number {
  const a0 = Math.atan2(from.y - centre.y, from.x - centre.x);
  const a1 = Math.atan2(to.y - centre.y, to.x - centre.x);
  let deg = startRotation + (a1 - a0) / RAD;
  if (snap) deg = Math.round(deg / 15) * 15;
  return normalAngle(Math.round(deg * 100) / 100);
}

/** Rotates a point about a centre. */
export function rotateAbout(p: Point, c: Point, deg: number): Point {
  const r = apply(rotate(deg), { x: p.x - c.x, y: p.y - c.y });
  return { x: c.x + r.x, y: c.y + r.y };
}

/** A world-space change of position as a change in a parent's space (its rotation undone). */
export function deltaIn(parent: Mat, dx: number, dy: number): Point {
  const inv = invert(parent);
  return { x: inv[0] * dx + inv[2] * dy, y: inv[1] * dx + inv[3] * dy };
}

/** Moves a point to the nearest axis from an origin (Shift-drag). */
export function lockAxis(dx: number, dy: number): Point {
  return Math.abs(dx) >= Math.abs(dy) ? { x: dx, y: 0 } : { x: 0, y: dy };
}

/** A line from `a` to `b` as the node's x, y, w and rotation (a line turns about its middle). */
export function lineFromPoints(a: Point, b: Point): { x: number; y: number; w: number; rotation: number } {
  const w = Math.hypot(b.x - a.x, b.y - a.y);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const rotation = w ? normalAngle(Math.atan2(b.y - a.y, b.x - a.x) / RAD) : 0;
  return { x: mid.x - w / 2, y: mid.y, w, rotation };
}

/** A line's two ends in its parent's space. */
export function lineEnds(n: { x: number; y: number; w: number; rotation: number }): [Point, Point] {
  const mid = { x: n.x + n.w / 2, y: n.y };
  const half = apply(rotate(n.rotation), { x: n.w / 2, y: 0 });
  return [
    { x: mid.x - half.x, y: mid.y - half.y },
    { x: mid.x + half.x, y: mid.y + half.y },
  ];
}

/** Snaps the direction from `a` to `b` to 45-degree steps (Shift while drawing a line). */
export function snapDirection(a: Point, b: Point): Point {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
}

/** The box drawn by dragging from `a` to `b`: Shift makes a square, Option draws from the centre. */
export function drawBox(a: Point, b: Point, mods: Mods): Box {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (mods.shift) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * s;
    dy = Math.sign(dy || 1) * s;
  }
  if (mods.alt) return { x: a.x - Math.abs(dx), y: a.y - Math.abs(dy), w: Math.abs(dx) * 2, h: Math.abs(dy) * 2 };
  return { x: Math.min(a.x, a.x + dx), y: Math.min(a.y, a.y + dy), w: Math.abs(dx), h: Math.abs(dy) };
}

/**
 * Scales a box that sat in `from` so it sits the same way in `to` (both axis-aligned, same
 * space). A rotated box scales its centre; its own sides scale by the axis they mostly follow.
 */
export function scaleInto(b: Box, rotation: number, from: Box, to: Box): Box {
  const sx = from.w ? to.w / from.w : 1;
  const sy = from.h ? to.h / from.h : 1;
  const cx = to.x + (b.x + b.w / 2 - from.x) * sx;
  const cy = to.y + (b.y + b.h / 2 - from.y) * sy;
  const turned = Math.abs(Math.sin(rotation * RAD)) > Math.abs(Math.cos(rotation * RAD));
  const w = Math.max(MIN_SIZE, b.w * (turned ? sy : sx));
  const h = Math.max(MIN_SIZE, b.h * (turned ? sx : sy));
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

// --- Scale (the K tool) ------------------------------------------------------------------------------

const k2 = (v: number) => Math.round(v * 100) / 100;

/**
 * A layer's own properties scaled by `s` (everything but its place): size, type size, line height,
 * letter spacing, stroke width, radii, effects, and an auto-layout frame's gap and padding.
 */
export function scaledProps(n: DesignNode, s: number): Record<string, unknown> {
  const set: Record<string, unknown> = { w: k2(n.w * s) };
  if (n.type !== "line") set.h = k2(n.h * s);
  if (n.type !== "group") {
    if (n.effects.length)
      set.effects = n.effects.map((e: Effect) => (!("x" in e) ? { ...e, blur: k2(e.blur * s) } : { ...e, x: k2(e.x * s), y: k2(e.y * s), blur: k2(e.blur * s), spread: k2(e.spread * s) }));
    if ("stroke" in n && n.stroke) set.stroke = { ...n.stroke, width: k2(n.stroke.width * s) };
    if ("radius" in n) {
      const r = n.radius;
      if (Array.isArray(r) ? r.some((v) => v) : r) set.radius = Array.isArray(r) ? r.map((v) => k2(v * s)) : k2(r * s);
    }
  }
  if (n.type === "text") {
    set.size = Math.max(1, k2(n.size * s));
    if (n.lineHeight) set.lineHeight = k2(n.lineHeight * s);
    if (n.letterSpacing) set.letterSpacing = k2(n.letterSpacing * s);
  }
  if (n.type === "frame" && (n.layout.gap || n.layout.padding.some((p) => p))) set.layout = { gap: k2(n.layout.gap * s), padding: n.layout.padding.map((p) => k2(p * s)) };
  return set;
}

/**
 * A scaled layer that fills its auto-layout parent gets a fixed size on that side, or its box
 * would stay as wide as the parent while everything in it shrinks. Hug sides stay: they follow
 * the scaled contents.
 */
export function fillToFixed(n: DesignNode): { sizing?: DesignNode["sizing"] } {
  if (n.sizing.h !== "fill" && n.sizing.v !== "fill") return {};
  return { sizing: { h: n.sizing.h === "fill" ? "fixed" : n.sizing.h, v: n.sizing.v === "fill" ? "fixed" : n.sizing.v } };
}

/** Ops that scale everything inside a layer by `s` about its top-left (its own place untouched). */
export function scaleInsideOps(doc: DesignDoc, id: string, s: number): Op[] {
  const ops: Op[] = [];
  const walk = (pid: string) => {
    const p = doc.nodes[pid];
    if (!p || (p.type !== "frame" && p.type !== "group")) return;
    for (const c of p.children) {
      const n = doc.nodes[c];
      if (!n) continue;
      ops.push({ op: "update", id: c, set: { ...scaledProps(n, s), x: k2(n.x * s), y: k2(n.y * s) } });
      walk(c);
    }
  };
  walk(id);
  return ops;
}
