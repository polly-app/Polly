// The Video editor's timeline, full width under the preview: the scenes (from the render report)
// with the frames of each, one track per layer of the composition's elements (named and coloured by
// what they hold: words, images, footage, sound), the video's sound as a waveform, and on the ruler
// the comments (numbered markers, a band for a stretch) and the engine's check findings. Click or
// drag to move the playhead; zoom to see more of each second.
//
// Nothing here changes the video itself. Dragging on the ruler marks a stretch for a note;
// dragging a clip moves it (or, by its ends, trims it), and the selected clip's bar offers Note,
// Split at the playhead, Speed and Volume (video and audio) and Delete. Each hand edit is kept as a
// note for the maker and drawn on its clip until it is sent back.

import { useEffect, useRef, useState } from "react";
import { readDemoVideo } from "../demo";
import { demoFrameStill, demoVideoReport } from "../demoMedia";
import type { Item, Note, NoteEdit, RenderReport } from "../types";
import { clock } from "../work";
import { Icon, type IconName } from "./icons";
import { type Clip, editedClip, markers, orderNotes, snapTime, type Track } from "./notes";

const FRAMES = 24;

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

const TAG_ICON: Record<string, IconName> = { video: "film", audio: "volume", img: "image", picture: "image", canvas: "image", svg: "image" };

/** What an element is, for its clip's colour and its track's name. */
export type ClipKind = "text" | "image" | "footage" | "sound";
export const clipKind = (tag: string): ClipKind => (tag === "video" ? "footage" : tag === "audio" ? "sound" : /^(img|picture|canvas|svg|image)$/.test(tag) ? "image" : "text");
const KIND_WORD: Record<ClipKind, string> = { text: "Text", image: "Images", footage: "Footage", sound: "Sound" };
const KIND_ICON: Record<ClipKind, IconName> = { text: "text", image: "image", footage: "film", sound: "volume" };

/** A track's name: what all its clips are ("Text", "Images"), else "Layer n". */
function trackName(t: Track, i: number, all: Track[]): { word: string; icon: IconName } {
  const kinds = new Set(t.clips.map((c) => clipKind(c.tag)));
  if (kinds.size !== 1) return { word: `Layer ${i + 1}`, icon: "layers" };
  const kind = [...kinds][0];
  const same = all.filter((o) => o.clips.length && o.clips.every((c) => clipKind(c.tag) === kind));
  return { word: same.length > 1 ? `${KIND_WORD[kind]} ${same.indexOf(t) + 1}` : KIND_WORD[kind], icon: KIND_ICON[kind] };
}

/** Soft made-up peaks for the demo's drawn video, which has no real sound. */
function demoPeaks(seed: string, n = 400): number[] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return Array.from({ length: n }, (_, i) => {
    const beat = 0.55 + 0.45 * Math.abs(Math.sin((i / n) * Math.PI * 16 + (h % 7)));
    const noise = 0.5 + 0.5 * Math.abs(Math.sin(i * 12.9898 + h) * 43758.5453 % 1);
    return Math.min(1, 0.18 + 0.6 * beat * noise) * Math.min(1, i / 12, (n - i) / 18);
  });
}
const SPEEDS = [0.5, 0.75, 1.25, 1.5, 2];
const VOLUMES = [0, 0.25, 0.5, 0.75, 1.5];
/** How close (px) a dragged edge comes to a target before it snaps. */
const SNAP_PX = 8;
/** How close (px) to a clip's end a drag trims instead of moving. */
const EDGE_PX = 7;

type Drag = { id: string; mode: "move" | "start" | "end"; x0: number; from: number; to: number; was: { from: number; to: number }; moved: boolean };
type Range = { x0: number; t0: number; from: number; to: number; on: boolean };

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
  /** The composition's elements as tracks, and the hand edits not yet sent back. */
  tracks?: Track[];
  edits?: readonly Note[];
  /** Whether hand edits and stretches can be made (the newest version, ready). */
  canNote?: boolean;
  picked?: string | null;
  onPickClip?(id: string | null): void;
  labelOf?(id: string): string;
  /** A stretch marked on the ruler. */
  onRange?(from: number, to: number): void;
  /** A note on a clip, over its stretch. */
  onClipNote?(clip: Clip): void;
  onEdit?(edit: NoteEdit, at: number | null): void;
  /** The stretch of the note being written, drawn on the ruler. */
  pendingRange?: { from: number; to: number } | null;
}) {
  const { duration, time, report, notes } = props;
  const demo = !!props.url && props.url.startsWith("demo-");
  const peaks = props.peaks ?? (demo && report?.elements?.some((e) => e.tag === "audio") ? demoPeaks(props.item.id) : null);
  const tracks = props.tracks ?? [];
  const edits = props.edits ?? [];
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [range, setRange] = useState<Range | null>(null);
  const [menu, setMenu] = useState<"speed" | "volume" | null>(null);
  const lanes = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const frames = useFilmstrip(props.url, duration);
  const width = () => lanes.current?.getBoundingClientRect().width ?? 1;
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
  const clips = tracks.flatMap((t) => t.clips);
  const picked = clips.find((c) => c.id === props.picked) ?? null;
  const checks = (report?.checks ?? []).filter((c) => c.at != null && c.severity !== "info");
  const rows = ["24px", "52px", ...tracks.map(() => "30px"), "36px"].join(" ");
  const framesIn = (from: number, to: number) => frames.filter((_, i) => {
    const t = ((i + 0.5) / FRAMES) * duration;
    return t >= from && t < to;
  });

  useEffect(() => setMenu(null), [props.picked]);
  // Keep the playhead in view while zoomed.
  useEffect(() => {
    const scroller = lanes.current?.parentElement;
    if (!scroller || zoom === 1 || !(duration > 0)) return;
    const x = (time / duration) * scroller.scrollWidth;
    if (x < scroller.scrollLeft + 40 || x > scroller.scrollLeft + scroller.clientWidth - 40) scroller.scrollLeft = x - scroller.clientWidth / 2;
  }, [time, zoom, duration]);

  /** A dragged time, snapped to the playhead, the ends, scene and other clips' edges. */
  const snap = (t: number, id: string) => {
    const targets = [0, duration, time, ...scenes.flatMap((s) => [s.from, s.to]), ...clips.filter((c) => c.id !== id).flatMap((c) => [c.from, c.to])];
    return Math.max(0, Math.min(duration, snapTime(t, targets, (SNAP_PX / width()) * duration)));
  };
  const startClip = (e: React.PointerEvent, clip: Clip, shown: { from: number; to: number }) => {
    e.stopPropagation();
    props.onPickClip?.(clip.id);
    if (!props.canNote || !(duration > 0)) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const mode = e.clientX - r.left < EDGE_PX ? "start" : r.right - e.clientX < EDGE_PX ? "end" : "move";
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ id: clip.id, mode, x0: e.clientX, from: shown.from, to: shown.to, was: { from: clip.from, to: clip.to }, moved: false });
  };
  const moveClip = (e: React.PointerEvent) => {
    if (!drag) return;
    const dt = ((e.clientX - drag.x0) / width()) * duration;
    const moved = drag.moved || Math.abs(e.clientX - drag.x0) > 3;
    if (!moved) return;
    const base = editedClip({ ...drag.was, id: drag.id, label: "", tag: "" }, edits);
    const length = base.to - base.from;
    let { from, to } = base;
    if (drag.mode === "move") {
      from = snap(base.from + dt, drag.id);
      // Snap whichever end lands closer to a target.
      const end = snap(base.to + dt, drag.id);
      if (Math.abs(end - (base.to + dt)) < Math.abs(from - (base.from + dt))) from = end - length;
      from = Math.max(0, Math.min(duration - length, from));
      to = from + length;
    } else if (drag.mode === "start") from = Math.min(snap(base.from + dt, drag.id), base.to - 0.1);
    else to = Math.max(snap(base.to + dt, drag.id), base.from + 0.1);
    setDrag({ ...drag, from, to, moved: true });
  };
  const endClip = () => {
    if (!drag) return;
    setDrag(null);
    const base = editedClip({ ...drag.was, id: drag.id, label: "", tag: "" }, edits);
    if (!drag.moved || (Math.abs(drag.from - base.from) < 0.05 && Math.abs(drag.to - base.to) < 0.05)) return;
    const r = (v: number) => Math.round(v * 100) / 100;
    props.onEdit?.({ op: drag.mode === "move" ? "move" : "trim", element: drag.id, start: r(drag.from), end: r(drag.to), wasStart: r(drag.was.from), wasEnd: r(drag.was.to) }, r(drag.from));
  };

  const label = (id: string) => props.labelOf?.(id) ?? id;
  const pickedShown = picked ? editedClip(picked, edits) : null;
  const media = picked && (picked.tag === "video" || picked.tag === "audio");
  const canSplit = !!picked && !!pickedShown && time > pickedShown.from + 0.05 && time < pickedShown.to - 0.05;

  return (
    <section className="med-card med-track" aria-label="Timeline">
      <header className="med-tl-bar">
        {picked && pickedShown ? (
          <span className="med-tl-pick" role="toolbar" aria-label={`${label(picked.id)}: clip actions`}>
            <span className="med-tl-pick-name">
              <Icon name={TAG_ICON[picked.tag] ?? "layers"} size={14} />
              {label(picked.id)}
              <span className="med-quiet">
                {clock(pickedShown.from, true)} – {clock(pickedShown.to, true)}
              </span>
            </span>
            {menu ? (
              <span className="med-seg" role="group" aria-label={menu === "speed" ? "Speed" : "Volume"}>
                {(menu === "speed" ? SPEEDS : VOLUMES).map((v) => (
                  <button
                    key={v}
                    type="button"
                    tabIndex={-1}
                    onClick={() => {
                      setMenu(null);
                      props.onEdit?.({ op: menu, element: picked.id, value: v }, pickedShown.from);
                    }}
                  >
                    {menu === "speed" ? `${v}×` : `${Math.round(v * 100)}%`}
                  </button>
                ))}
                <button type="button" tabIndex={-1} aria-label="Close" onClick={() => setMenu(null)}>
                  <Icon name="close" size={14} />
                </button>
              </span>
            ) : (
              props.canNote && (
                <>
                  <button type="button" tabIndex={-1} className="med-btn is-small" onClick={() => props.onClipNote?.(picked)} title="A note on this element over its time">
                    <Icon name="note" size={14} /> Note
                  </button>
                  <button type="button" tabIndex={-1} className="med-btn is-small" disabled={!canSplit} onClick={() => props.onEdit?.({ op: "split", element: picked.id }, Math.round(time * 100) / 100)} title="Split at the playhead">
                    <Icon name="scissors" size={14} /> Split
                  </button>
                  {media && (
                    <>
                      <button type="button" tabIndex={-1} className="med-btn is-small" onClick={() => setMenu("speed")}>
                        <Icon name="gauge" size={14} /> Speed
                      </button>
                      <button type="button" tabIndex={-1} className="med-btn is-small" onClick={() => setMenu("volume")}>
                        <Icon name="volume" size={14} /> Volume
                      </button>
                    </>
                  )}
                  <button type="button" tabIndex={-1} className="med-btn is-small" disabled={pickedShown.deleted} onClick={() => props.onEdit?.({ op: "delete", element: picked.id }, pickedShown.from)}>
                    <Icon name="trash" size={14} /> Delete
                  </button>
                </>
              )
            )}
            <button type="button" tabIndex={-1} className="med-iconbtn" aria-label="Done with this clip" onClick={() => props.onPickClip?.(null)}>
              <Icon name="close" />
            </button>
          </span>
        ) : (
          <span className="mse-tl-hint">
            <b>
              {scenes.length} {scenes.length === 1 ? "scene" : "scenes"} · {clock(duration)}
            </b>
            {notes.length > 0 && <span> · {notes.length} {notes.length === 1 ? "comment" : "comments"}</span>}
            {props.canNote && <span className="mse-tl-how"> · Drag across the ruler to talk about a stretch, drag a clip to move or trim it</span>}
          </span>
        )}
        <span className="med-spacer" />
        <button type="button" tabIndex={-1} className="med-iconbtn" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(1, z / 1.5))} disabled={zoom <= 1}>
          <Icon name="zoomOut" />
        </button>
        <input className="med-zoom" type="range" min={1} max={6} step={0.1} value={zoom} tabIndex={-1} aria-label="Timeline zoom" onChange={(e) => setZoom(Number(e.target.value))} />
        <button type="button" tabIndex={-1} className="med-iconbtn" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(6, z * 1.5))} disabled={zoom >= 6}>
          <Icon name="zoomIn" />
        </button>
        <button type="button" tabIndex={-1} className="mse-tl-fit" onClick={() => setZoom(1)} disabled={zoom === 1} title="Fit the whole video">
          {zoom === 1 ? "Fit" : `${Math.round(zoom * 100)}%`}
        </button>
      </header>
      <div className="med-tl-body">
        <div className="med-tl-names" style={{ gridTemplateRows: rows }}>
          <div className="med-tl-name is-ruler" />
          <div className="med-tl-name is-scenes">
            <Icon name="scene" />
            <span>Scenes</span>
          </div>
          {tracks.map((t, i) => {
            const name = trackName(t, i, tracks);
            return (
              <div key={t.track} className="med-tl-name is-track" data-kind={clipKind(t.clips[0]?.tag ?? "")}>
                <Icon name={name.icon} />
                <span>{name.word}</span>
              </div>
            );
          })}
          <div className="med-tl-name is-sound">
            <Icon name="volume" />
            <span>Mix</span>
          </div>
        </div>
        <div className="med-tl-scroll">
          <div
            ref={lanes}
            className="med-tl-lanes"
            style={{ width: `${zoom * 100}%`, gridTemplateRows: rows }}
            onPointerDown={(e) => {
              const target = e.target as HTMLElement;
              if (target.closest(".med-tl-marker, .med-tl-check")) return;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              if (target.closest(".med-tl-ruler") && props.canNote) {
                const t = at(e.clientX);
                setRange({ x0: e.clientX, t0: t, from: t, to: t, on: false });
                props.onSeek(t);
                return;
              }
              if (!target.closest(".med-tl-el")) props.onPickClip?.(null);
              dragging.current = true;
              props.onSeek(at(e.clientX));
            }}
            onPointerMove={(e) => {
              if (range) {
                const on = range.on || Math.abs(e.clientX - range.x0) > 4;
                const t = at(e.clientX);
                setRange({ ...range, on, from: Math.min(range.t0, t), to: Math.max(range.t0, t) });
                if (!on) return;
                props.onSeek(t);
                return;
              }
              if (dragging.current) props.onSeek(at(e.clientX));
            }}
            onPointerUp={() => {
              dragging.current = false;
              if (range) {
                setRange(null);
                if (range.on && range.to - range.from >= 0.1) props.onRange?.(Math.round(range.from * 100) / 100, Math.round(range.to * 100) / 100);
              }
            }}
            onPointerCancel={() => {
              dragging.current = false;
              setRange(null);
            }}
          >
            <div className="med-tl-ruler" data-range={props.canNote || undefined}>
              {ticks.map((t) => (
                <span key={t} style={{ left: pct(t) }}>
                  {clock(t)}
                </span>
              ))}
              {notes
                .filter((n) => n.at !== null && n.to != null)
                .map((n) => (
                  <i key={`band-${n.id}`} className="med-tl-band" data-state={n.state} style={{ left: pct(n.at as number), width: pct((n.to as number) - (n.at as number)) }} aria-hidden />
                ))}
              {checks.map((c, i) => (
                <button key={`check-${i}`} type="button" tabIndex={-1} className="med-tl-check" data-severity={c.severity} style={{ left: pct(c.at as number) }} title={`${c.why}${c.hint ? ` ${c.hint}` : ""}`} aria-label={`Check at ${clock(c.at as number, true)}: ${c.why}`} onClick={() => props.onSeek(c.at as number)}>
                  !
                </button>
              ))}
              {markers(notes, duration).map(({ note, left }) => (
                <button
                  key={note.id}
                  type="button"
                  tabIndex={-1}
                  className="med-tl-marker"
                  data-state={note.state}
                  data-edit={note.edit ? true : undefined}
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
                <span key={`${s.from}-${i}`} className="med-tl-clip mse-scene" data-on={time >= s.from && time < s.to ? true : undefined} style={{ left: pct(s.from), width: pct(s.to - s.from) }} title={`${s.title}, ${clock(s.from)} to ${clock(s.to)}`}>
                  <span className="mse-scene-name">
                    <b>{String(i + 1).padStart(2, "0")}</b>
                    {s.title}
                  </span>
                  <span className="mse-scene-frames" aria-hidden>
                    {framesIn(s.from, s.to).map((f, k) => (
                      <img key={k} src={f} alt="" draggable={false} />
                    ))}
                  </span>
                </span>
              ))}
            </div>
            {tracks.map((t) => (
              <div key={t.track} className="med-tl-lane is-track">
                {t.clips.map((clip) => {
                  const shown = editedClip(clip, edits);
                  const live = drag?.id === clip.id && drag.moved ? { from: drag.from, to: drag.to } : shown;
                  const changed = Math.abs(live.from - clip.from) > 0.01 || Math.abs(live.to - clip.to) > 0.01;
                  return (
                    <span key={clip.id} className="med-tl-elwrap">
                      {changed && <span className="med-tl-was" style={{ left: pct(clip.from), width: pct(clip.to - clip.from) }} aria-hidden />}
                      <span
                        className="med-tl-el"
                        data-kind={clipKind(clip.tag)}
                        data-picked={props.picked === clip.id || undefined}
                        data-edited={changed || shown.badge || shown.cuts.length ? true : undefined}
                        data-deleted={shown.deleted || undefined}
                        data-editable={props.canNote || undefined}
                        style={{ left: pct(live.from), width: pct(Math.max(0, live.to - live.from)) }}
                        title={`${label(clip.id)}, ${clock(live.from, true)} to ${clock(live.to, true)}`}
                        onPointerDown={(e) => startClip(e, clip, shown)}
                        onPointerMove={moveClip}
                        onPointerUp={(e) => {
                          e.stopPropagation();
                          endClip();
                        }}
                        onPointerCancel={() => setDrag(null)}
                      >
                        <span className="med-tl-el-name">{label(clip.id)}</span>
                        {shown.badge && <span className="med-tl-el-badge">{shown.badge}</span>}
                        {shown.cuts.map((c) => (
                          <i key={c} className="med-tl-cut" style={{ left: `${((c - live.from) / Math.max(0.001, live.to - live.from)) * 100}%` }} aria-hidden />
                        ))}
                      </span>
                    </span>
                  );
                })}
              </div>
            ))}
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
            {props.pendingRange && !range?.on && <span className="med-tl-range is-pending" style={{ left: pct(props.pendingRange.from), width: pct(props.pendingRange.to - props.pendingRange.from) }} aria-hidden />}
            {range?.on && (
              <span className="med-tl-range" style={{ left: pct(range.from), width: pct(range.to - range.from) }} aria-hidden>
                <b>
                  {clock(range.from, true)} – {clock(range.to, true)}
                </b>
              </span>
            )}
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
