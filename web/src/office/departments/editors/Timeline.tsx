// The Video editor's timeline, full width under the preview. View only: tracks for the scenes (from
// the render report), the picture (a strip of frames), the sound (its waveform) and the notes (as
// numbered markers on the ruler), with the playhead across them all. Click or drag to move the
// playhead; zoom to see more of each second.

import { useEffect, useRef, useState } from "react";
import { readDemoVideo } from "../demo";
import { demoFrameStill, demoVideoReport } from "../demoMedia";
import type { Item, Note, RenderReport } from "../types";
import { clock } from "../work";
import { Icon } from "./icons";
import { markers, orderNotes } from "./notes";

const FRAMES = 12;

/** A strip of frames across the video, made once per file (the demo draws them; a real file is
 * seeked in a hidden player and drawn small). */
function useFilmstrip(url: string | null, duration: number): string[] {
  const [frames, setFrames] = useState<string[]>([]);
  useEffect(() => {
    setFrames([]);
    if (!url || !(duration > 0)) return;
    const times = Array.from({ length: FRAMES }, (_, i) => ((i + 0.5) / FRAMES) * duration);
    const demo = readDemoVideo(url);
    if (demo) {
      const report = demoVideoReport(demo.seed, demo.seconds);
      setFrames(times.map((t) => demoFrameStill(demo.seed, demo.title, t, report, 160)));
      return;
    }
    let live = true;
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.src = url;
    const canvas = document.createElement("canvas");
    const out: string[] = [];
    const next = () => {
      if (!live) return;
      if (out.length >= times.length) return setFrames(out);
      video.currentTime = times[out.length];
    };
    video.addEventListener("loadeddata", next, { once: true });
    video.addEventListener("seeked", () => {
      if (!live || !video.videoWidth) return;
      canvas.width = 160;
      canvas.height = Math.round((160 * video.videoHeight) / video.videoWidth);
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      out.push(canvas.toDataURL("image/jpeg", 0.7));
      next();
    });
    return () => {
      live = false;
      video.removeAttribute("src");
      video.load();
    };
  }, [url, duration]);
  return frames;
}

export function Timeline(props: {
  item: Item;
  url: string | null;
  duration: number;
  time: number;
  fps: number;
  report: RenderReport | null;
  peaks: number[] | null;
  notes: readonly Note[];
  loop: { from: number; to: number } | null;
  onSeek(t: number): void;
  onPickNote(note: Note): void;
}) {
  const { duration, time, report, peaks, notes } = props;
  const [zoom, setZoom] = useState(1);
  const lanes = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const frames = useFilmstrip(props.url, duration);
  const at = (clientX: number) => {
    const r = lanes.current?.getBoundingClientRect();
    if (!r || !(duration > 0)) return 0;
    return Math.max(0, Math.min(duration, ((clientX - r.left) / r.width) * duration));
  };
  const order = orderNotes(notes);
  const pct = (t: number) => `${duration > 0 ? (t / duration) * 100 : 0}%`;
  const scenes = report?.scenes.length ? report.scenes : duration > 0 ? [{ from: 0, to: duration, title: "Whole video", elements: [] }] : [];
  const step = tickStep(duration / zoom);
  const ticks = duration > 0 ? Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step) : [];

  // Keep the playhead in view while zoomed.
  useEffect(() => {
    const scroller = lanes.current?.parentElement;
    if (!scroller || zoom === 1 || !(duration > 0)) return;
    const x = (time / duration) * scroller.scrollWidth;
    if (x < scroller.scrollLeft + 40 || x > scroller.scrollLeft + scroller.clientWidth - 40) scroller.scrollLeft = x - scroller.clientWidth / 2;
  }, [time, zoom, duration]);

  return (
    <section className="med-card med-track" aria-label="Timeline">
      <header className="med-tl-bar">
        <span className="med-quiet">
          {scenes.length} {scenes.length === 1 ? "scene" : "scenes"} · {clock(duration)}
          {notes.length > 0 && ` · ${notes.length} ${notes.length === 1 ? "note" : "notes"}`}
        </span>
        <span className="med-spacer" />
        <button type="button" tabIndex={-1} className="med-iconbtn" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(1, z / 1.5))} disabled={zoom <= 1}>
          <Icon name="zoomOut" />
        </button>
        <input className="med-zoom" type="range" min={1} max={6} step={0.1} value={zoom} tabIndex={-1} aria-label="Timeline zoom" onChange={(e) => setZoom(Number(e.target.value))} />
        <button type="button" tabIndex={-1} className="med-iconbtn" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(6, z * 1.5))} disabled={zoom >= 6}>
          <Icon name="zoomIn" />
        </button>
      </header>
      <div className="med-tl-body">
        <div className="med-tl-names">
          <div className="med-tl-name is-ruler" />
          <div className="med-tl-name">
            <Icon name="scene" />
            <span>Scenes</span>
          </div>
          <div className="med-tl-name">
            <Icon name="film" />
            <span>Picture</span>
          </div>
          <div className="med-tl-name">
            <Icon name="volume" />
            <span>Sound</span>
          </div>
        </div>
        <div className="med-tl-scroll">
          <div
            ref={lanes}
            className="med-tl-lanes"
            style={{ width: `${zoom * 100}%` }}
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest(".med-tl-marker")) return;
              dragging.current = true;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              props.onSeek(at(e.clientX));
            }}
            onPointerMove={(e) => dragging.current && props.onSeek(at(e.clientX))}
            onPointerUp={() => (dragging.current = false)}
            onPointerCancel={() => (dragging.current = false)}
          >
            <div className="med-tl-ruler">
              {ticks.map((t) => (
                <span key={t} style={{ left: pct(t) }}>
                  {clock(t)}
                </span>
              ))}
              {markers(notes, duration).map(({ note, left }) => (
                <button
                  key={note.id}
                  type="button"
                  tabIndex={-1}
                  className="med-tl-marker"
                  data-state={note.state}
                  style={{ left: `${left * 100}%` }}
                  title={`${clock(note.at ?? 0, true)}: ${note.text}`}
                  onClick={() => props.onPickNote(note)}
                >
                  {order.indexOf(note) + 1}
                </button>
              ))}
            </div>
            <div className="med-tl-lane is-scenes">
              {scenes.map((s, i) => (
                <span key={`${s.from}-${i}`} className="med-tl-clip" data-on={time >= s.from && time < s.to ? true : undefined} style={{ left: pct(s.from), width: pct(s.to - s.from) }} title={`${s.title}, ${clock(s.from)} to ${clock(s.to)}`}>
                  <Icon name="scene" size={14} />
                  <span>{s.title}</span>
                </span>
              ))}
            </div>
            <div className="med-tl-lane is-picture">
              <span className="med-tl-strip">
                {frames.map((f, i) => (
                  <img key={i} src={f} alt="" draggable={false} />
                ))}
              </span>
            </div>
            <div className="med-tl-lane is-sound">
              {peaks ? (
                <span className="med-tl-audio">
                  <Waveform peaks={peaks} className="med-tl-wave" />
                </span>
              ) : (
                <span className="med-tl-silent">No sound</span>
              )}
            </div>
            {props.loop && <span className="med-tl-loop" style={{ left: pct(props.loop.from), width: pct(props.loop.to - props.loop.from) }} aria-hidden />}
            <span className="med-tl-head" style={{ left: pct(time) }} aria-hidden />
          </div>
        </div>
      </div>
    </section>
  );
}

function tickStep(duration: number): number {
  for (const s of [0.5, 1, 2, 5, 10, 15, 30, 60]) if (duration / s <= 10) return s;
  return 120;
}

/** Peaks as bars on a canvas, drawn when they or the size change. */
export function Waveform({ peaks, className }: { peaks: number[]; className: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const draw = () => {
      const ratio = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.floor(el.clientWidth * ratio));
      const h = Math.max(1, Math.floor(el.clientHeight * ratio));
      el.width = w;
      el.height = h;
      const ctx = el.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = getComputedStyle(el).color;
      const bars = Math.max(1, Math.min(peaks.length, Math.floor(w / (3 * ratio))));
      const bw = w / bars;
      const top = Math.max(...peaks, 0.001);
      for (let i = 0; i < bars; i++) {
        const v = peaks[Math.floor((i / bars) * peaks.length)] / top;
        const bh = Math.max(ratio, v * h * 0.9);
        ctx.fillRect(i * bw, (h - bh) / 2, Math.max(ratio, bw - ratio), bh);
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
  }, [peaks]);
  return <canvas ref={canvas} className={className} aria-hidden />;
}
