// How the iPad moves: the raise and lower, the settle, the idle sway, and how the DOM screen
// follows the 3D one. Pure functions of time plus one small clock, so the DOM loop
// (DeviceStage), the 3D loop (IPad) and the world camera (HubCamera) all agree on the pose in
// the same frame without talking to each other.
//
// Units: metres and radians in the iPad camera's space (camera at the origin looking down -z,
// y up). The DOM screen is laid out flat at its rest rectangle; `layoutFromDom` turns that
// rectangle into the scale (CSS pixels per metre) and the rest position, so at rest the 3D
// screen lands exactly on the DOM one.

import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";

/** The iPad camera's vertical field of view. Also sets the CSS perspective. */
export const DEVICE_FOV = 34;
/** Screen width in metres (an 11-inch iPad's display). Fixes the real size of body and hands. */
export const SCREEN_W_M = 0.245;
export const OPEN_MS = 450;
export const CLOSE_MS = 340;
/** Reduced motion: a plain fade. */
export const FADE_MS = 200;

/** Lowered pose: below the view, nearer the body, screen tipped back toward the sky. */
const DROP = 0.3;
const NEAR = 0.07;
const TILT = 0.85;
const ROLL = 0.06;
const YAW = 0.05;

// --- Clock --------------------------------------------------------------------------------------

export type DeviceClock = {
  open: boolean;
  /** Raise progress when the last change happened (so a reversal starts from where it was). */
  from: number;
  at: number;
  reduced: boolean;
};

export const reducedMotion = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const clock: DeviceClock = { open: false, from: 0, at: -1e9, reduced: false };

/** Records an open/close change. Every reader calls this with the current flag; the first wins. */
export function syncClock(open: boolean, now: number, reduced = reducedMotion(), c: DeviceClock = clock): DeviceClock {
  if (open !== c.open) {
    c.from = MathUtils.clamp(progressAt(c, now), 0, 1);
    c.open = open;
    c.at = now;
    c.reduced = reduced;
  }
  return c;
}

export const deviceClock = (): DeviceClock => clock;

const easeOutBack = (u: number, k: number) => 1 + (k + 1) * (u - 1) ** 3 + k * (u - 1) ** 2;
const easeInOutCubic = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const easeInCubic = (u: number) => u * u * u;
const clamp01 = (v: number) => MathUtils.clamp(v, 0, 1);

const duration = (c: DeviceClock) => (c.reduced ? FADE_MS : c.open ? OPEN_MS : CLOSE_MS);
/** Linear time through the current move, 0 to 1. */
export const phaseAt = (c: DeviceClock, now: number) => clamp01((now - c.at) / duration(c));

/** Raise progress, 0 lowered to 1 up. Opening overshoots a little past 1 before it settles. */
export function progressAt(c: DeviceClock, now: number): number {
  const u = phaseAt(c, now);
  if (c.reduced) return c.open ? c.from + (1 - c.from) * u : c.from * (1 - u);
  return c.open ? c.from + (1 - c.from) * easeOutBack(u, 0.55) : c.from * (1 - easeInOutCubic(u));
}

/** True once the iPad is fully down and nothing needs drawing. */
export const isGone = (c: DeviceClock, now: number) => !c.open && phaseAt(c, now) >= 1;
/** True once the iPad is up and still: the DOM screen is flat and sharp. */
export const isSettled = (c: DeviceClock, now: number) => c.open && phaseAt(c, now) >= 1;

// --- Pose ---------------------------------------------------------------------------------------

export type Pose = {
  /** Offset from the rest position, metres. */
  x: number;
  y: number;
  z: number;
  /** Tilt (top away is negative), yaw and roll, radians, about the bottom edge of the screen. */
  rx: number;
  ry: number;
  rz: number;
  /** Idle sway in whole CSS pixels (kept whole so text stays sharp). */
  swayX: number;
  swayY: number;
  /** Overall opacity (reduced motion fades) and the world's dim, 0 to 1. */
  opacity: number;
  dim: number;
  /** 0 at rest, up to 1 while moving: the glass sheen brightens as it swings through the light. */
  motion: number;
};

export function poseAt(c: DeviceClock, now: number, out: Pose = blankPose()): Pose {
  const p = progressAt(c, now);
  const u = phaseAt(c, now);
  out.x = 0;
  out.swayX = 0;
  out.swayY = 0;
  if (c.reduced) {
    out.y = out.z = out.rx = out.ry = out.rz = out.motion = 0;
    out.opacity = clamp01(p);
    out.dim = clamp01(p);
    return out;
  }
  // The tilt lags the lift a touch and rocks past upright once (a wrist settling); the roll
  // swings through and back. Closing tips it back as it drops, gathering speed like a lowered arm.
  const tilt = c.open ? c.from + (1 - c.from) * easeOutBack(clamp01((u - 0.06) / 0.94), 1.5) : c.from * (1 - easeInCubic(u));
  const roll = c.open ? c.from + (1 - c.from) * easeOutBack(u, 2.2) : c.from * (1 - easeInOutCubic(u));
  out.y = -DROP * (1 - p);
  out.z = NEAR * (1 - p);
  out.rx = -TILT * (1 - tilt);
  out.ry = YAW * (1 - roll) * 0.6;
  out.rz = ROLL * (1 - roll);
  out.opacity = 1;
  out.dim = clamp01(p);
  out.motion = phaseAt(c, now) >= 1 ? 0 : Math.sin(Math.PI * u);
  if (c.open && u >= 1) {
    // Breathing: a slow rise and fall, and a slower drift side to side, eased in after the settle.
    const t = (now - c.at - OPEN_MS) / 1000;
    const amp = clamp01(t / 1.5);
    out.swayY = Math.round(amp * 2 * Math.sin(t * 1.45));
    out.swayX = Math.round(amp * 1.2 * Math.sin(t * 0.83 + 0.7));
  }
  return out;
}

export const blankPose = (): Pose => ({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, swayX: 0, swayY: 0, opacity: 0, dim: 0, motion: 0 });

/** Slow drift of the reflections while held, radians; the pointer adds to it. */
export const swayLight = (now: number) => ({ x: 0.04 * Math.sin(now / 2300), y: 0.07 * Math.sin(now / 3100 + 1.3) });

// --- Layout -------------------------------------------------------------------------------------

export type Layout = {
  /** Stage (canvas) size and the screen's rest rectangle, CSS pixels. */
  stageW: number;
  stageH: number;
  left: number;
  top: number;
  w: number;
  h: number;
  /** Corner radius of the DOM screen, CSS pixels. */
  radius: number;
  /** CSS pixels per metre at the rest plane, and the CSS perspective in pixels. */
  scale: number;
  perspective: number;
  /** Screen centre at rest, iPad camera space (metres). */
  rest: Vector3;
  /** Screen size in metres. */
  wM: number;
  hM: number;
};

export function layoutFromDom(stageW: number, stageH: number, left: number, top: number, w: number, h: number, radius: number, out?: Layout): Layout {
  const perspective = stageH / 2 / Math.tan(MathUtils.degToRad(DEVICE_FOV) / 2);
  const scale = Math.max(w, 1) / SCREEN_W_M;
  const d = perspective / scale;
  const o = out ?? ({ rest: new Vector3() } as Layout);
  o.stageW = stageW;
  o.stageH = stageH;
  o.left = left;
  o.top = top;
  o.w = w;
  o.h = h;
  o.radius = radius;
  o.scale = scale;
  o.perspective = perspective;
  o.rest.set((left + w / 2 - stageW / 2) / scale, -(top + h / 2 - stageH / 2) / scale, -d);
  o.wM = SCREEN_W_M;
  o.hM = h / scale;
  return o;
}

/** The layout the screen will have in a stage of this size, before the DOM screen exists. */
export function guessLayout(stageW: number, stageH: number): Layout {
  // Mirrors device.css: padding 44 / 100 / 112, an aspect of 1.44, at most 1560 wide.
  const w = Math.max(1, Math.min(stageW - 200, (stageH - 156) * 1.44, 1560));
  const h = w / 1.44;
  return layoutFromDom(stageW, stageH, (stageW - w) / 2, 44 + (stageH - 156 - h) / 2, w, h, 23);
}

// --- Matrices -----------------------------------------------------------------------------------

const _q = new Quaternion();
const _e = new Euler();
const _pivot = new Matrix4();
const _rot = new Matrix4();
const _unpivot = new Matrix4();
const _v = new Vector3();

/** The screen's frame in iPad camera space: origin at the screen centre, on the glass. */
export function screenMatrix(l: Layout, pose: Pose, out: Matrix4): Matrix4 {
  _v.set(l.rest.x + pose.x + pose.swayX / l.scale, l.rest.y + pose.y - pose.swayY / l.scale, l.rest.z + pose.z);
  // Rotate about the bottom edge, where the hands are.
  const pivotY = -l.hM / 2;
  out.makeTranslation(_v.x, _v.y, _v.z);
  _pivot.makeTranslation(0, pivotY, 0);
  _rot.makeRotationFromQuaternion(_q.setFromEuler(_e.set(pose.rx, pose.ry, pose.rz, "XYZ")));
  _unpivot.makeTranslation(0, -pivotY, 0);
  return out.multiply(_pivot).multiply(_rot).multiply(_unpivot);
}

const _flipScale = new Matrix4();
const _unflipScale = new Matrix4();
const _toRest = new Matrix4();
const _css = new Matrix4();

/**
 * The CSS transform that lays the DOM screen (transform-origin at its centre, parent perspective
 * `l.perspective` about the stage centre) exactly over the 3D screen.
 */
export function cssTransform(l: Layout, screen: Matrix4): string {
  const s = l.scale;
  _flipScale.makeScale(s, -s, s);
  _unflipScale.makeScale(1 / s, -1 / s, 1 / s);
  _toRest.makeTranslation(-l.rest.x, -l.rest.y, -l.rest.z);
  _css.copy(_flipScale).multiply(_toRest).multiply(screen).multiply(_unflipScale);
  const e = _css.elements;
  let str = "matrix3d(";
  for (let i = 0; i < 16; i++) str += (i ? "," : "") + (Math.abs(e[i]) < 1e-9 ? 0 : +e[i].toFixed(6));
  return str + ")";
}

/** What the DOM screen's `transform` should be: none when flat (sharp), else the 3D match. */
export function domTransform(l: Layout, pose: Pose, screen: Matrix4): string {
  const flat = pose.x === 0 && pose.y === 0 && pose.z === 0 && pose.rx === 0 && pose.ry === 0 && pose.rz === 0;
  if (flat) return pose.swayX || pose.swayY ? `translate(${pose.swayX}px, ${pose.swayY}px)` : "none";
  return cssTransform(l, screen);
}
