// The colour picker and the paint editor: saturation and brightness square, hue and opacity
// sliders, hex; for gradients a stop bar (click to add, drag to move, select to recolour) and
// an angle. Changes while dragging are previews; the release commits.

import { useEffect, useRef, useState } from "react";
import type { LinearPaint, Paint, RadialPaint, Stop } from "../../../shared/design/types";
import { NumberField, Segmented, Select } from "./fields";
import { Icon } from "./icons";

export type Hsv = { h: number; s: number; v: number };

export function hexToRgb(hex: string): { r: number; g: number; b: number; a: number } {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16) || 0;
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
}

const hex2 = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
export const rgbToHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

export function rgbToHsv(r: number, g: number, b: number): Hsv {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/** A colour typed by hand ("fff", "#1a2b3c", "1a2b3c80") as #rrggbb plus alpha, or null. */
export function readHex(text: string): { hex: string; a: number | null } | null {
  const t = text.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(t)) return { hex: "#" + [...t].map((c) => c + c).join(""), a: null };
  if (/^[0-9a-f]{6}$/.test(t)) return { hex: "#" + t, a: null };
  if (/^[0-9a-f]{8}$/.test(t)) return { hex: "#" + t.slice(0, 6), a: parseInt(t.slice(6), 16) / 255 };
  return null;
}

/** Drag on an element, reporting 0..1 positions. */
function useDrag(onMove: (x: number, y: number, final: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const handlers = {
    onPointerDown(e: React.PointerEvent) {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      report(e, false);
    },
    onPointerMove(e: React.PointerEvent) {
      if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) report(e, false);
    },
    onPointerUp(e: React.PointerEvent) {
      report(e, true);
    },
  };
  const report = (e: React.PointerEvent, final: boolean) => {
    const r = ref.current!.getBoundingClientRect();
    onMove(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)), final);
  };
  return { ref, handlers };
}

export function ColorPicker({ color, alpha, onChange }: { color: string; alpha: number; onChange(hex: string, alpha: number, final: boolean): void }) {
  const rgb = hexToRgb(color);
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(rgb.r, rgb.g, rgb.b));
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  // Follow outside changes (keep the hue when the colour is grey).
  useEffect(() => {
    if (hsvToHex(hsv) === color.slice(0, 7)) return;
    const next = rgbToHsv(rgb.r, rgb.g, rgb.b);
    setHsv((h) => ({ ...next, h: next.s === 0 ? h.h : next.h }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [color]);
  const set = (next: Hsv, a: number, final: boolean) => {
    setHsv(next);
    onChange(hsvToHex(next), a, final);
  };
  const sv = useDrag((x, y, final) => set({ ...hsv, s: x, v: 1 - y }, alpha, final));
  const hue = useDrag((x, _y, final) => set({ ...hsv, h: Math.min(359.9, x * 360) }, alpha, final));
  const op = useDrag((x, _y, final) => onChange(hsvToHex(hsv), Math.round(x * 100) / 100, final));
  const pure = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  const hex = hsvToHex(hsv);
  return (
    <div className="de-picker">
      <div ref={sv.ref} className="de-picker-sv" style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${pure})` }} {...sv.handlers}>
        <span className="de-picker-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
      </div>
      <div ref={hue.ref} className="de-picker-bar is-hue" {...hue.handlers}>
        <span className="de-picker-thumb" style={{ left: `${(hsv.h / 360) * 100}%`, background: pure }} />
      </div>
      <div ref={op.ref} className="de-picker-bar is-alpha" {...op.handlers}>
        <span className="de-picker-alpha-fill" style={{ background: `linear-gradient(to right, transparent, ${hex})` }} />
        <span className="de-picker-thumb" style={{ left: `${alpha * 100}%`, background: hex }} />
      </div>
      <div className="de-picker-row">
        <span className="de-swatch is-big" style={{ ["--c" as string]: hex, ["--a" as string]: alpha }} />
        <input
          className="de-input de-hex"
          value={hexDraft ?? hex.slice(1).toUpperCase()}
          spellCheck={false}
          onChange={(e) => setHexDraft(e.target.value)}
          onBlur={() => {
            const r = hexDraft !== null ? readHex(hexDraft) : null;
            setHexDraft(null);
            if (r) onChange(r.hex, r.a ?? alpha, true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
        <NumberField value={Math.round(alpha * 100)} min={0} max={100} suffix="%" decimals={0} onChange={(v) => onChange(hex, v / 100, true)} title="Opacity" />
      </div>
    </div>
  );
}

const STOP_DEFAULT: Stop[] = [
  { at: 0, color: "#3d3d3d" },
  { at: 1, color: "#ffffff" },
];

/** A paint's editor: kind switch, then a colour picker or a gradient editor or an image fit. */
export function PaintEditor({ paint, onChange, allowImage, onPickImage }: { paint: Paint; onChange(p: Paint, final: boolean): void; allowImage: boolean; onPickImage?(): void }) {
  const kinds = [
    { value: "solid" as const, label: "Solid", title: "Solid colour" },
    { value: "linear" as const, label: "Linear", title: "Linear gradient" },
    { value: "radial" as const, label: "Radial", title: "Radial gradient" },
    ...(allowImage ? [{ value: "image" as const, label: "Image", title: "Picture" }] : []),
  ];
  const [stopAt, setStopAt] = useState(0);
  const switchKind = (k: Paint["type"]) => {
    if (k === paint.type) return;
    const first = paint.type === "solid" ? paint.color : paint.type === "image" ? "#d9d9d9" : paint.stops[0]?.color;
    if (k === "solid") onChange({ type: "solid", color: first ?? "#d9d9d9", opacity: "opacity" in paint ? paint.opacity : 1, visible: paint.visible }, true);
    else if (k === "linear" || k === "radial") {
      const stops = paint.type === "linear" || paint.type === "radial" ? paint.stops : [{ at: 0, color: first ?? STOP_DEFAULT[0].color }, { at: 1, color: "#ffffff" }];
      onChange(k === "linear" ? { type: "linear", angle: paint.type === "linear" ? paint.angle : 180, stops, opacity: "opacity" in paint ? paint.opacity : 1, visible: paint.visible } : { type: "radial", stops, opacity: "opacity" in paint ? paint.opacity : 1, visible: paint.visible }, true);
    } else onPickImage?.();
  };
  return (
    <div className="de-paint-editor">
      <Segmented value={paint.type} options={kinds} onChange={switchKind} />
      {paint.type === "solid" && <ColorPicker color={paint.color} alpha={paint.opacity} onChange={(hex, a, final) => onChange({ ...paint, color: hex, opacity: a }, final)} />}
      {(paint.type === "linear" || paint.type === "radial") && <GradientEditor paint={paint} at={Math.min(stopAt, paint.stops.length - 1)} setAt={setStopAt} onChange={onChange} />}
      {paint.type === "image" && (
        <div className="de-paint-image">
          <Select
            value={paint.fit}
            options={[
              { value: "cover", label: "Fill (crop)" },
              { value: "contain", label: "Fit" },
              { value: "fill", label: "Stretch" },
              { value: "tile", label: "Tile" },
            ]}
            onChange={(fit) => onChange({ ...paint, fit }, true)}
          />
          <button type="button" className="de-btn" onClick={onPickImage}>
            <Icon name="image" /> Replace picture
          </button>
        </div>
      )}
    </div>
  );
}

function GradientEditor({ paint, at, setAt, onChange }: { paint: LinearPaint | RadialPaint; at: number; setAt(i: number): void; onChange(p: Paint, final: boolean): void }) {
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const stops = paint.stops;
  const sorted = [...stops].sort((a, b) => a.at - b.at);
  const css = `linear-gradient(to right, ${sorted.map((s) => `${s.color} ${s.at * 100}%`).join(", ")})`;
  const setStops = (next: Stop[], final: boolean) => onChange({ ...paint, stops: next }, final);
  const posOf = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * 1000) / 1000;
  };
  const stop = stops[at];
  return (
    <div className="de-gradient">
      <div
        ref={bar}
        className="de-gradient-bar"
        style={{ background: css }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).dataset.stop !== undefined) return;
          if (stops.length >= 16) return;
          const pos = posOf(e.clientX);
          const near = sorted.reduce((a, b) => (Math.abs(b.at - pos) < Math.abs(a.at - pos) ? b : a));
          const next = [...stops, { at: pos, color: near.color }];
          setStops(next, true);
          setAt(next.length - 1);
        }}
      >
        {stops.map((s, i) => (
          <span
            key={i}
            data-stop=""
            className="de-gradient-stop"
            aria-selected={i === at}
            style={{ left: `${s.at * 100}%`, background: s.color }}
            onPointerDown={(e) => {
              e.stopPropagation();
              setAt(i);
              drag.current = i;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (drag.current !== i) return;
              setStops(
                stops.map((x, j) => (j === i ? { ...x, at: posOf(e.clientX) } : x)),
                false,
              );
            }}
            onPointerUp={(e) => {
              if (drag.current !== i) return;
              drag.current = null;
              setStops(
                stops.map((x, j) => (j === i ? { ...x, at: posOf(e.clientX) } : x)),
                true,
              );
            }}
          />
        ))}
      </div>
      <div className="de-gradient-row">
        {paint.type === "linear" && <NumberField label={<Icon name="rotate" size={13} />} value={paint.angle} suffix="°" decimals={0} title="Angle" onChange={(v) => onChange({ ...paint, angle: v }, true)} />}
        <NumberField label="Stop" value={stop ? Math.round(stop.at * 100) : 0} suffix="%" min={0} max={100} decimals={0} onChange={(v) => setStops(stops.map((x, j) => (j === at ? { ...x, at: v / 100 } : x)), true)} />
        <button type="button" className="de-iconbtn" title="Remove stop" disabled={stops.length <= 2} onClick={() => {
          setStops(stops.filter((_s, j) => j !== at), true);
          setAt(0);
        }}>
          <Icon name="minus" />
        </button>
      </div>
      {stop && <ColorPicker color={stop.color.slice(0, 7)} alpha={stop.color.length === 9 ? parseInt(stop.color.slice(7), 16) / 255 : 1} onChange={(hex, a, final) => setStops(stops.map((x, j) => (j === at ? { ...x, color: a >= 1 ? hex : hex + hex2(a * 255) } : x)), final)} />}
    </div>
  );
}

/** A swatch for any paint. */
export function paintCss(p: Paint, assetUrl: (a: string) => string): string {
  if (p.type === "solid") return p.color;
  if (p.type === "linear") return `linear-gradient(${p.angle}deg, ${p.stops.map((s) => `${s.color} ${s.at * 100}%`).join(", ")})`;
  if (p.type === "radial") return `radial-gradient(${p.stops.map((s) => `${s.color} ${s.at * 100}%`).join(", ")})`;
  return `center / cover no-repeat url("${assetUrl(p.asset)}")`;
}
