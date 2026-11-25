// The Posters editor's stage: the poster fitted whole on a dotted canvas, zoom and pan, comments
// pinned on spots, a before and after slider against the version before, and every piece of the
// same job side by side.
//
// Keys: + − zoom · 0 fit · W the whole job

import { useEffect, useMemo, useRef, useState } from "react";
import { useDepartments } from "../departmentStore";
import { ItemPicture } from "../ItemPicture";
import type { Item } from "../types";
import { groupOf } from "../work";
import type { StageProps } from "./EditorShell";
import { Icon } from "./icons";
import { NotesLayer } from "./NotesLayer";
import { useFileUrl } from "./Screen";

const ZOOMS = [1, 1.5, 2, 3, 4];

/** The natural size of a picture at a URL. */
function useNaturalSize(url: string | null, fallback: { width: number; height: number }) {
  const [size, setSize] = useState(fallback);
  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.onload = () => img.naturalWidth && setSize({ width: img.naturalWidth, height: img.naturalHeight });
    img.src = url;
  }, [url]);
  return size;
}

export function PosterStage({ item, other, notes, pending, canNote, onPick, onPickNote, register, compare }: StageProps) {
  const { data } = useDepartments();
  const { url, broken } = useFileUrl(item);
  const otherFile = useFileUrl(other ?? item);
  const format = data.jobs[item.jobId]?.format;
  const size = useNaturalSize(url, { width: format?.width || 1080, height: format?.height || 1080 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [split, setSplit] = useState(50);
  const [whole, setWhole] = useState(false);
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);

  const zoomTo = (z: number) => {
    setZoom(z);
    if (z === 1) setPan({ x: 0, y: 0 });
  };
  const zoomBy = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= zoom);
    zoomTo(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? ZOOMS.length - 1 : i) + dir))]);
  };

  useEffect(() => {
    register({
      jump() {
        setWhole(false);
        zoomTo(1);
      },
      keys(e) {
        if (e.key === "+" || e.key === "=") zoomBy(1);
        else if (e.key === "-") zoomBy(-1);
        else if (e.key === "0") zoomTo(1);
        else if (e.code === "KeyW") !e.repeat && setWhole((w) => !w);
        else return false;
        return true;
      },
    });
    return () => register(null);
  });

  // The newest of every piece in the same job (all its sizes and options).
  const siblings = useMemo(() => {
    const best = new Map<string, Item>();
    for (const i of Object.values(data.items)) {
      if (i.jobId !== item.jobId || groupOf(i.kind) !== "posters") continue;
      const seen = best.get(i.group);
      if (!seen || i.version > seen.version) best.set(i.group, i);
    }
    return [...best.values()].sort((a, b) => a.createdAt - b.createdAt);
  }, [data.items, item.jobId]);

  return (
    <section className="mse-stage mse-card" data-poster aria-label="Preview">
      {broken ? (
        <p className="mse-screen-msg">The poster could not be loaded.</p>
      ) : whole ? (
        <div className="med-whole" aria-label="The whole job">
          {siblings.map((s) => (
            <figure key={s.id} data-current={s.group === item.group || undefined}>
              <ItemPicture item={s} size="lg" />
              <figcaption>v{s.version}</figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <div
          className="med-canvas"
          data-zoomed={zoom > 1 || undefined}
          onWheel={(e) => {
            if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 30) return;
            zoomBy(e.deltaY < 0 ? 1 : -1);
          }}
          onPointerDown={(e) => {
            if (zoom === 1 || e.button !== 0) return;
            drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            if (Math.hypot(dx, dy) > 4) d.moved = true;
            if (d.moved) setPan({ x: d.px + dx, y: d.py + dy });
          }}
          onPointerUp={() => {
            setTimeout(() => (drag.current = null), 0);
          }}
          onClickCapture={(e) => {
            // A drag to pan is not a click on the poster.
            if (drag.current?.moved) e.stopPropagation();
          }}
        >
          <div className="med-poster-zoom" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, ["--med-zoom" as string]: zoom }}>
            <NotesLayer media={size} all={notes} shown={notes} pending={pending} enabled={canNote} onPick={(spot) => onPick({ at: null, x: spot.x, y: spot.y, element: null })} onPickNote={onPickNote}>
              {url && <img className="med-screen-media is-shadowed" src={url} alt={item.brief} draggable={false} />}
              {other && otherFile.url && (
                <span className="med-before" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} aria-hidden>
                  <img className="med-screen-media" src={otherFile.url} alt="" draggable={false} />
                </span>
              )}
              {other && <span className="med-split-line" style={{ left: `${split}%` }} aria-hidden />}
            </NotesLayer>
          </div>
        </div>
      )}
      <div className="mse-transport">
        <span className="mse-tools" role="group" aria-label="Comment tools">
          <button type="button" tabIndex={-1} aria-pressed={canNote && !other && !whole} aria-label="Comment" title="Comment: click a spot on the poster" disabled={!canNote || !!other || whole}>
            <Icon name="note" />
          </button>
          {canNote && !other && !whole && <span className="mse-tool-hint">Click a spot to comment</span>}
        </span>
        <div className="mse-transport-mid">
          {other && !whole ? (
            <label className="med-split">
              <span>v{other.version}</span>
              <input type="range" min={0} max={100} value={split} tabIndex={-1} aria-label="Before and after" onChange={(e) => setSplit(Number(e.target.value))} />
              <span>v{item.version}</span>
            </label>
          ) : (
            <>
              <button type="button" tabIndex={-1} className="mse-icon" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoomBy(-1)} disabled={whole || zoom <= 1}>
                <Icon name="zoomOut" />
              </button>
              <button type="button" tabIndex={-1} className="mse-zoomword" onClick={() => zoomTo(1)} disabled={whole} title="Fit (0)">
                {zoom === 1 ? "Fit" : `${Math.round(zoom * 100)}%`}
              </button>
              <button type="button" tabIndex={-1} className="mse-icon" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomBy(1)} disabled={whole || zoom >= ZOOMS.at(-1)!}>
                <Icon name="zoomIn" />
              </button>
              <span className="mse-timecode">
                {size.width} × {size.height}
              </span>
            </>
          )}
        </div>
        <div className="mse-transport-end">
          {siblings.length > 1 && (
            <button type="button" tabIndex={-1} className="mse-icon" aria-pressed={whole} aria-label="The whole job" title={`The whole job, ${siblings.length} pieces (W)`} onClick={() => setWhole(!whole)}>
              <Icon name="layers" />
            </button>
          )}
          <button type="button" tabIndex={-1} className="mse-icon" aria-pressed={compare.on} aria-label="Before and after" title={compare.can ? "Before and after (V)" : "No version before this one"} onClick={compare.toggle} disabled={!compare.can || whole}>
            <Icon name="compare" />
          </button>
        </div>
      </div>
    </section>
  );
}
