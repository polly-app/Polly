// The screen-space layer over the canvas: hover and selection outlines, handles, smart guides and
// gaps, the marquee, size labels, frame names, agents' edits outlined in their colour, and
// comment pins. Lines stay one pixel thick at any zoom. Positions are measured after the layers
// have been drawn (a layout effect), so auto layout and hug sizes are where the page put them.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Camera, toScreen } from "./camera";
import type { Controller } from "./controller";
import { boundsOf, type Point } from "./geom";
import { distances } from "./snap";
import { handleCursor, handlePoints, selectionGeometry, type SelectionGeometry } from "./selection";
import { selects, useCtl, useEditor } from "./store";
import { agentColor, workingFrames } from "./agents";
import { AgentCursors, WorkChip } from "./ui/Agents";
import { CommentPins } from "./ui/Comments";

type Geometry = {
  sel: SelectionGeometry | null;
  outlines: Point[][];
  hover: Point[] | null;
  flashes: { key: number; color: string; polys: Point[][] }[];
  labels: { id: string; name: string; at: Point; w: number; selected: boolean; corners: Point[] }[];
  parentBox: Point[] | null;
  /** Option-hover: the selection's box and the hovered layer's box (page space). */
  measure: { a: { x: number; y: number; w: number; h: number }; b: { x: number; y: number; w: number; h: number }; hover: Point[] } | null;
};

function measure(ctl: Controller): Geometry {
  const s = ctl.state;
  const doc = s.doc;
  const sel = selectionGeometry(ctl);
  const outlines = s.selection.length > 1 ? s.selection.filter((id) => doc.nodes[id]).map((id) => ctl.corners(id)) : [];
  const hover = s.hover && doc.nodes[s.hover] && !s.selection.includes(s.hover) ? ctl.corners(s.hover) : null;
  const flashes = s.flashes.map((f) => ({ key: f.key, color: f.color, polys: f.ids.filter((id) => doc.nodes[id] && pageOfIs(ctl, id)).map((id) => ctl.corners(id)) }));
  const page = doc.pages.find((p) => p.id === s.pageId);
  const labels = (page?.children ?? [])
    .filter((id) => doc.nodes[id]?.type === "frame" && doc.nodes[id].visible)
    .map((id) => {
      const c = ctl.corners(id);
      const x = Math.min(...c.map((p) => p.x));
      const y = Math.min(...c.map((p) => p.y));
      const w = Math.max(...c.map((p) => p.x)) - x;
      return { id, name: doc.nodes[id].name, at: { x, y }, w, selected: s.selection.includes(id), corners: c };
    });
  // The frame a single selected layer sits in, drawn faintly.
  let parentBox: Point[] | null = null;
  if (s.selection.length === 1) {
    const parent = doc.nodes[s.selection[0]]?.parent;
    if (parent && doc.nodes[parent] && doc.nodes[parent].parent && doc.nodes[doc.nodes[parent].parent]) parentBox = ctl.corners(parent);
  }
  let measure: Geometry["measure"] = null;
  const hovered = s.hover && doc.nodes[s.hover] ? s.hover : null;
  if (s.altHeld && hovered && s.selection.length && !s.selection.includes(hovered)) {
    const a = boundsOf(s.selection.filter((id) => doc.nodes[id]).flatMap((id) => ctl.corners(id)));
    const hc = ctl.corners(hovered);
    measure = { a, b: boundsOf(hc), hover: hc };
  }
  return { sel, outlines, hover, flashes, labels, parentBox, measure };
}

function pageOfIs(ctl: Controller, id: string): boolean {
  let at: string | undefined = id;
  const doc = ctl.state.doc;
  while (at && doc.nodes[at]) at = doc.nodes[at].parent;
  return at === ctl.state.pageId;
}

const poly = (pts: Point[], cam: Camera) =>
  pts
    .map((p) => toScreen(cam, p))
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

export function Overlay({ onLabelDown }: { onLabelDown(e: React.PointerEvent, id: string): void }) {
  const ctl = useCtl();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const hoverId = useEditor((s) => s.hover);
  const flashes = useEditor((s) => s.flashes);
  const pageId = useEditor((s) => s.pageId);
  const cam = useEditor((s) => s.camera);
  const guides = useEditor((s) => s.guides);
  const gaps = useEditor((s) => s.gaps);
  const marquee = useEditor((s) => s.marquee);
  const sizeLabel = useEditor((s) => s.sizeLabel);
  const editing = useEditor((s) => s.editingText);
  const tool = useEditor((s) => s.tool);
  const assets = useEditor((s) => s.assetsVersion);
  const altHeld = useEditor((s) => s.altHeld);
  const work = useEditor((s) => s.work);
  const presence = useEditor((s) => s.presence);
  const cursors = useEditor((s) => s.cursors);
  // Working screens expire with time: tick while anything is marked.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!Object.keys(work).length && !Object.values(presence).some((p) => p.text)) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [work, presence]);
  const working = workingFrames(doc, work, presence, now);
  const [geo, setGeo] = useState<Geometry | null>(null);
  const last = useRef("");

  useLayoutEffect(() => {
    const next = measure(ctl);
    const key = JSON.stringify(next);
    if (key !== last.current) {
      last.current = key;
      setGeo(next);
    }
  }, [ctl, doc, selection, hoverId, flashes, pageId, editing, assets, altHeld]);

  // Fonts and pictures settle a moment after the first draw.
  useLayoutEffect(() => {
    const again = () => {
      const next = measure(ctl);
      const key = JSON.stringify(next);
      if (key !== last.current) {
        last.current = key;
        setGeo(next);
      }
    };
    const t = setTimeout(again, 120);
    void document.fonts?.ready.then(again);
    return () => clearTimeout(t);
  }, [ctl, doc, pageId]);

  const busy = !!marquee || guides.length > 0;
  const g = geo;
  const sel = g?.sel;
  let selLabel: { at: Point; text: string } | null = null;
  if (sizeLabel) {
    const p = toScreen(cam, sizeLabel.at);
    selLabel = { at: { x: p.x, y: p.y + 18 }, text: sizeLabel.text };
  } else if (sel && !editing) {
    const s = sel.corners.map((p) => toScreen(cam, p));
    const bottom = Math.max(...s.map((p) => p.y));
    const cx = (Math.min(...s.map((p) => p.x)) + Math.max(...s.map((p) => p.x))) / 2;
    selLabel = { at: { x: cx, y: bottom + 16 }, text: sel.line ? `${Math.round(sel.w)}` : `${fmtSize(sel.w)} × ${fmtSize(sel.h)}` };
  }

  return (
    <div className="de-overlay">
      <svg className="de-overlay-svg" width="100%" height="100%">
        {g?.parentBox && <polygon points={poly(g.parentBox, cam)} className="de-parent-box" />}
        {g?.hover && !busy && !g.measure && <polygon points={poly(g.hover, cam)} className="de-hover" />}
        {g?.measure && !busy && (
          <>
            <polygon points={poly(g.measure.hover, cam)} className="de-measure-box" />
            {distances(g.measure.a, g.measure.b).map((d, i) => {
              const a = toScreen(cam, { x: d.x1, y: d.y1 });
              const b = toScreen(cam, { x: d.x2, y: d.y2 });
              const mx = (a.x + b.x) / 2;
              const my = (a.y + b.y) / 2;
              const text = fmtSize(d.value);
              const w = text.length * 6.4 + 10;
              return (
                <g key={`m-${i}`}>
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="de-gap" />
                  <rect x={mx - w / 2} y={my - 9} width={w} height={18} rx={4} className="de-gap-pill" />
                  <text x={mx} y={my + 4} className="de-gap-text">
                    {text}
                  </text>
                </g>
              );
            })}
          </>
        )}
        {g?.flashes.map((f) => f.polys.map((p, i) => <polygon key={`${f.key}-${i}`} points={poly(p, cam)} className="de-flash" style={{ stroke: f.color }} />))}
        {g?.outlines.map((o, i) => <polygon key={i} points={poly(o, cam)} className="de-outline" />)}
        {sel && !editing && !sel.line && <polygon points={poly(sel.corners, cam)} className="de-sel" />}
        {sel && editing && <polygon points={poly(sel.corners, cam)} className="de-sel is-editing" />}
        {sel?.line && (
          <line
            x1={toScreen(cam, sel.line[0]).x}
            y1={toScreen(cam, sel.line[0]).y}
            x2={toScreen(cam, sel.line[1]).x}
            y2={toScreen(cam, sel.line[1]).y}
            className="de-sel"
          />
        )}
        {sel && !editing && sel.editable && !busy && selects(tool) && !sel.line &&
          handlePoints(sel, cam).map((h) => <rect key={h.handle} x={h.at.x - 4} y={h.at.y - 4} width={8} height={8} rx={1.5} className="de-handle" style={{ cursor: handleCursor(h.handle, 0) }} />)}
        {sel?.line && !editing && sel.editable && sel.line.map((p, i) => <circle key={i} cx={toScreen(cam, p).x} cy={toScreen(cam, p).y} r={4.5} className="de-handle" />)}
        {guides.map((gd, i) => {
          const a = toScreen(cam, { x: gd.x1, y: gd.y1 });
          const b = toScreen(cam, { x: gd.x2, y: gd.y2 });
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="de-guide" />;
        })}
        {gaps.map((gp, i) => {
          const a = toScreen(cam, { x: gp.x1, y: gp.y1 });
          const b = toScreen(cam, { x: gp.x2, y: gp.y2 });
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          const text = fmtSize(gp.value);
          const w = text.length * 6.4 + 10;
          return (
            <g key={`gap-${i}`}>
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="de-gap" />
              <rect x={mx - w / 2} y={my - 9} width={w} height={18} rx={4} className="de-gap-pill" />
              <text x={mx} y={my + 4} className="de-gap-text">
                {text}
              </text>
            </g>
          );
        })}
        {marquee && (() => {
          const a = toScreen(cam, { x: marquee.x, y: marquee.y });
          return <rect x={a.x} y={a.y} width={marquee.w * cam.zoom} height={marquee.h * cam.zoom} className="de-marquee" />;
        })()}
      </svg>
      {g && working.size > 0 && (
        <svg className="de-overlay-svg is-under" width="100%" height="100%">
          {g.labels
            .filter((l) => working.has(l.id))
            .map((l) => (
              <polygon key={l.id} points={poly(l.corners, cam)} className="de-working" style={{ stroke: agentColor(working.get(l.id)!) }} />
            ))}
        </svg>
      )}
      {g?.labels.map((l) => {
        const at = toScreen(cam, l.at);
        const width = Math.max(40, l.w * cam.zoom);
        const agent = working.get(l.id);
        const by = agent ? (presence[agent]?.by ?? cursors[agent]?.by) : undefined;
        return (
          <div
            key={l.id}
            className="de-frame-label"
            data-selected={l.selected || undefined}
            data-stack={by && width < 260 ? "" : undefined}
            style={{ left: at.x, top: at.y - (by && width < 260 ? 46 : 22) }}
            onPointerDown={(e) => onLabelDown(e, l.id)}
            onDoubleClick={() => ctl.store.set({ renaming: l.id, leftTab: "layers" })}
            title={l.name}
          >
            <span className="de-frame-name" style={{ maxWidth: by && width >= 260 ? width - 150 : width }}>
              {l.name}
            </span>
            {by && <WorkChip by={by} compact={width < 120} />}
          </div>
        );
      })}
      <AgentCursors />
      {selLabel && (
        <div className="de-size-label" style={{ left: selLabel.at.x, top: selLabel.at.y }}>
          {selLabel.text}
        </div>
      )}
      <CommentPins />
    </div>
  );
}

const fmtSize = (v: number) => String(Math.round(v * 100) / 100);
