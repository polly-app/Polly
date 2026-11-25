// A map window that pans and zooms: the drawing (a square) is laid out at the zoomed size, so it
// stays sharp, and the pins on top are placed in plain pixels, so they keep their size. Drag to
// pan, scroll or double-click to zoom, and the buttons in the corner zoom, fit the drawing and
// find the player. A scale bar shows metres at the current zoom.
//
// Sizes are layout pixels (offsetWidth), not screen pixels: the tablet's screen may be scaled.

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MapPoint } from "./mapModel";

/** Where a point of the drawing (0..1 on both axes) is in the window, layout pixels. */
export type Place = (p: MapPoint) => { left: number; top: number };

type Cam = { k: number; cx: number; cy: number };
const HOME: Cam = { k: 1, cx: 0.5, cy: 0.5 };
/** How long a button's zoom glides, ms (matches map.css). */
const GLIDE_MS = 240;
/** A press that moves less than this is a click, not a drag, px. */
const DRAG_SLOP = 4;
/** Scale bar lengths to choose from, metres. */
const NICE = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500];

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

type Props = {
  /** What the window shows, for assistive tech. */
  label: string;
  /** The drawing's share of the window's short side at zoom 1. */
  fit?: number;
  maxZoom?: number;
  /** Metres across the drawing's square, for the scale bar. */
  metres: number;
  /** The drawing: fills its square. Kept out of re-renders by the caller (memo). */
  art: ReactNode;
  /** The pins over the drawing, placed with `place`; `span` is the drawing's side in pixels. */
  pins(place: Place, zoom: number, span: number): ReactNode;
  /** Where "Show me" centres, on the drawing; null hides it. */
  locate?: MapPoint | null;
  /** A new value puts the view back to the whole drawing (another floor). */
  resetKey?: string | number;
  /** Where the view glides to when `key` changes: a point and a zoom, or the whole drawing (null). */
  focus?: { key: string; at: MapPoint | null; zoom: number } | null;
  /** Called when a drag or a zoom starts (the caller hides what floats over a pin). */
  onMove?(): void;
  /** Room kept free along the bottom (a bar floats there), px: the drawing centres above it. */
  inset?: number;
  /** More tools under the zoom ones (the legend). */
  corner?: ReactNode;
  className?: string;
};

export function MapViewport({ label, fit = 1, maxZoom = 4, metres, art, pins, locate = null, resetKey, focus = null, inset = 0, onMove, corner, className }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [full, setSize] = useState({ w: 0, h: 0 });
  // The part of the window the drawing is laid out in: all of it but the inset along the bottom.
  const size = { w: full.w, h: Math.max(0, full.h - inset) };
  const [cam, setCam] = useState<Cam>(HOME);
  const [glide, setGlide] = useState(false);
  const [dragging, setDragging] = useState(false);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize((was) => (was.w === el.clientWidth && was.h === el.clientHeight ? was : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => setCam(HOME), [resetKey]);

  const side = Math.min(size.w, size.h) * fit;
  // The latest geometry, for handlers that outlive a render.
  const geo = useRef({ side, w: size.w, h: size.h, maxZoom });
  geo.current = { side, w: size.w, h: size.h, maxZoom };
  const moved = useRef(onMove);
  moved.current = onMove;

  /** Keeps the zoom in range and the drawing in the window. */
  const fix = useCallback((c: Cam): Cam => {
    const { side: s, w, h, maxZoom: max } = geo.current;
    const k = clamp(c.k, 1, max);
    const span = s * k || 1;
    const hx = w / 2 / span;
    const hy = h / 2 / span;
    const axis = (v: number, half: number) => (half >= 0.5 ? 0.5 : clamp(v, half, 1 - half));
    return { k, cx: axis(c.cx, hx), cy: axis(c.cy, hy) };
  }, []);

  const glideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const smoothly = useCallback((update: (c: Cam) => Cam) => {
    setGlide(true);
    if (glideTimer.current) clearTimeout(glideTimer.current);
    glideTimer.current = setTimeout(() => setGlide(false), GLIDE_MS + 40);
    moved.current?.();
    setCam((c) => fix(update(c)));
  }, [fix]);
  useEffect(() => () => void (glideTimer.current && clearTimeout(glideTimer.current)), []);

  // A new focus glides there (once the window has a size).
  const focusKey = focus && side > 0 ? focus.key : null;
  useEffect(() => {
    if (!focusKey || !focus) return;
    const { at, zoom } = focus;
    smoothly(() => (at ? { k: zoom, cx: at.x, cy: at.y } : HOME));
    // Only a new key moves the view; the same focus again leaves the user's pan alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  /** A pointer position in the window's layout pixels. */
  const local = useCallback((e: { clientX: number; clientY: number }) => {
    const el = box.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    const s = r.width / (el.offsetWidth || 1) || 1;
    return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
  }, []);

  /** Zoom by `factor`, keeping the point under (x, y) where it is. */
  const zoomAt = useCallback(
    (x: number, y: number, factor: number) => (c: Cam): Cam => {
      const { side: s, w, h, maxZoom: max } = geo.current;
      const span = s * c.k || 1;
      const ax = (x - (w / 2 - c.cx * span)) / span;
      const ay = (y - (h / 2 - c.cy * span)) / span;
      const k = clamp(c.k * factor, 1, max);
      const next = s * k || 1;
      return { k, cx: ax - (x - w / 2) / next, cy: ay - (y - h / 2) / next };
    },
    [],
  );

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      // A pinch on a trackpad comes as a wheel with ctrl held, in small steps.
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0022));
      moved.current?.();
      setCam((c) => fix(zoomAt(p.x, p.y, factor)(c)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [fix, local, zoomAt]);

  const drag = useRef<{ x: number; y: number; cx: number; cy: number; on: boolean } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("button, input, a, [data-no-pan]")) return;
    const p = local(e);
    drag.current = { x: p.x, y: p.y, cx: cam.cx, cy: cam.cy, on: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const p = local(e);
    const dx = p.x - d.x;
    const dy = p.y - d.y;
    if (!d.on) {
      if (Math.hypot(dx, dy) < DRAG_SLOP) return;
      d.on = true;
      setDragging(true);
      moved.current?.();
    }
    setCam((c) => {
      const span = geo.current.side * c.k || 1;
      return fix({ k: c.k, cx: d.cx - dx / span, cy: d.cy - dy / span });
    });
  };
  const onPointerUp = () => {
    drag.current = null;
    setDragging(false);
  };
  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest("button, input, a, [data-no-pan]")) return;
    const p = local(e);
    smoothly(zoomAt(p.x, p.y, e.shiftKey ? 0.5 : 2));
  };

  const span = side * cam.k;
  const tx = size.w / 2 - cam.cx * span;
  const ty = size.h / 2 - cam.cy * span;
  const place: Place = (p) => ({ left: tx + p.x * span, top: ty + p.y * span });

  // The scale bar: the longest round length that fits in about 96 px.
  const perMetre = span / metres;
  const bar = [...NICE].reverse().find((m) => m * perMetre <= 96) ?? NICE[0];
  const zoomed = cam.k > 1.001 || Math.abs(cam.cx - 0.5) > 0.001 || Math.abs(cam.cy - 0.5) > 0.001;

  return (
    <div
      ref={box}
      className={`mv${className ? ` ${className}` : ""}`}
      role="group"
      aria-label={label}
      data-glide={glide || undefined}
      data-dragging={dragging || undefined}
      style={{ "--mv-k": cam.k.toFixed(3) } as React.CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
    >
      {side > 0 && (
        <>
          <div className="mv-art" style={{ width: span, height: span, transform: `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)` }}>
            {art}
          </div>
          <div className="mv-pins">{pins(place, cam.k, span)}</div>
        </>
      )}

      <div className="mv-tools" data-no-pan>
        <div className="mv-group">
          <button type="button" tabIndex={-1} onClick={() => smoothly((c) => zoomAt(size.w / 2, size.h / 2, 1.6)(c))} disabled={cam.k >= maxZoom - 0.001} aria-label="Zoom in" title="Zoom in">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
              <path d="M8 3.5v9M3.5 8h9" />
            </svg>
          </button>
          <button type="button" tabIndex={-1} onClick={() => smoothly((c) => zoomAt(size.w / 2, size.h / 2, 1 / 1.6)(c))} disabled={cam.k <= 1.001} aria-label="Zoom out" title="Zoom out">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
              <path d="M3.5 8h9" />
            </svg>
          </button>
        </div>
        <div className="mv-group">
          <button type="button" tabIndex={-1} onClick={() => smoothly(() => HOME)} disabled={!zoomed} aria-label="Show the whole map" title="Show the whole map">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
              <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
            </svg>
          </button>
          {locate && (
            <button type="button" tabIndex={-1} onClick={() => smoothly((c) => ({ k: Math.max(c.k, 2.2), cx: locate.x, cy: locate.y }))} aria-label="Show where you are" title="Show where you are">
              <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
                <circle cx="8" cy="8" r="4.2" />
                <path d="M8 1.5v2.3M8 12.2v2.3M1.5 8h2.3M12.2 8h2.3" />
              </svg>
            </button>
          )}
        </div>
        {corner}
      </div>

      <div className="mv-scale" aria-hidden>
        <span className="mv-scale-bar" style={{ width: `${(bar * perMetre).toFixed(1)}px` }} />
        <span>{bar} m</span>
      </div>
    </div>
  );
}
