// A design file drawn read-only, for places that show a canvas without editing it (the UI Studio's
// wall screen): the page's dotted canvas with its frames fitted to the box, each frame's name over
// it, the layers as a tree, and one layer's properties. Layers are drawn with the shared `nodeCss`,
// as the editor's `NodeView` draws them, but with no controller, store or input: the document comes
// in as a prop and the whole of it is drawn again only when it changes.

import { type CSSProperties, Fragment } from "react";
import { boundsInParent } from "../../shared/design/ops";
import { type AssetUrl, inFlow, lineSvg, nodeCss, reactStyle, vectorSvg } from "../../shared/design/style";
import { TYPE_NAME } from "../../shared/design/presets";
import type { DesignDoc, DesignNode, Page, Paint } from "../../shared/design/types";
import { canvasColor, type Camera, fitBox, gridSpacing } from "./camera";
import { Icon, layerIcon } from "./ui/icons";
import "./canvasPreview.css";

type Box = { x: number; y: number; w: number; h: number };

/** The page shown: the one named, else the first with anything on it, else the first. */
export function previewPage(doc: DesignDoc, pageId?: string | null): Page | undefined {
  return doc.pages.find((p) => p.id === pageId) ?? doc.pages.find((p) => p.children.length) ?? doc.pages[0];
}

/** The box around a page's visible top-level layers, or null when it has none. */
export function pageBounds(doc: DesignDoc, page: Page): Box | null {
  let box: Box | null = null;
  for (const id of page.children) {
    const n = doc.nodes[id];
    if (!n || !n.visible) continue;
    const b = boundsInParent(n);
    if (!box) box = { ...b };
    else {
      const x = Math.min(box.x, b.x);
      const y = Math.min(box.y, b.y);
      box = { x, y, w: Math.max(box.x + box.w, b.x + b.w) - x, h: Math.max(box.y + box.h, b.y + b.h) - y };
    }
  }
  return box;
}

/** The camera that fits a page's layers in a `w` x `h` view, with room above each frame for its name. */
export function previewCamera(doc: DesignDoc, page: Page, w: number, h: number, pad = 28): Camera {
  const box = pageBounds(doc, page);
  if (!box) return { x: w / 2, y: h / 2, zoom: 1 };
  const cam = fitBox({ ...box, y: box.y - 16, h: box.h + 16 }, w, h, pad, 1);
  return cam;
}

/**
 * A layer's box in page space, when it is placed by x and y all the way up (no auto layout on the
 * way, no turn); null otherwise, as it is then known only once drawn.
 */
export function pageBox(doc: DesignDoc, id: string): Box | null {
  const n = doc.nodes[id];
  if (!n) return null;
  let x = n.x;
  let y = n.y;
  let at: DesignNode | undefined = n;
  while (at) {
    const parent: DesignNode | undefined = doc.nodes[at.parent];
    if (at.rotation || inFlow(at, parent)) return null;
    if (!parent) break;
    x += parent.x;
    y += parent.y;
    at = parent;
  }
  return { x, y, w: n.w, h: n.h };
}

/** Styles drawn once per node object (and parent): an unchanged layer is not worked out again. */
const styles = new WeakMap<DesignNode, { parent: DesignNode | undefined; assets: AssetUrl; css: Record<string, string> }>();
function styleOf(node: DesignNode, parent: DesignNode | undefined, assets: AssetUrl): Record<string, string> {
  const hit = styles.get(node);
  if (hit && hit.parent === parent && hit.assets === assets) return hit.css;
  const css = reactStyle(nodeCss(node, parent, assets));
  styles.set(node, { parent, assets, css });
  return css;
}

function Layer({ doc, id, assets }: { doc: DesignDoc; id: string; assets: AssetUrl }) {
  const node = doc.nodes[id];
  if (!node) return null;
  const style = styleOf(node, doc.nodes[node.parent], assets);
  if (node.type === "frame" || node.type === "group") {
    return (
      <div style={style}>
        {node.children.map((c) => (
          <Layer key={c} doc={doc} id={c} assets={assets} />
        ))}
      </div>
    );
  }
  if (node.type === "text") return <div style={style}>{node.text}</div>;
  if (node.type === "line") return <div style={style} dangerouslySetInnerHTML={{ __html: lineSvg(node) }} />;
  if (node.type === "vector") return <div style={style} dangerouslySetInnerHTML={{ __html: vectorSvg(node) }} />;
  return <div style={style} />;
}

type CanvasProps = {
  doc: DesignDoc;
  /** The view's size, CSS px. */
  width: number;
  height: number;
  /** An asset's picture URL (a blank one until it has loaded). */
  assets: AssetUrl;
  pageId?: string | null;
  /** A layer drawn selected: its box, corner handles and size. */
  selected?: string | null;
};

/** The canvas: dots, the frames fitted to the view with their names, and the selection. */
export function CanvasPreview({ doc, width, height, assets, pageId, selected }: CanvasProps) {
  const page = previewPage(doc, pageId);
  if (!page) return <div className="cpv-canvas" style={{ width, height }} />;
  const cam = previewCamera(doc, page, width, height);
  const grid = gridSpacing(cam.zoom);
  const background = canvasColor(page.background) ?? "#eceff3";
  const sel = selected ? pageBox(doc, selected) : null;
  return (
    <div className="cpv-canvas" style={{ width, height, backgroundColor: background }}>
      <div
        className="cpv-dots"
        data-dots={`${grid} ${cam.x} ${cam.y}`}
        style={{ backgroundSize: `${grid}px ${grid}px`, backgroundPosition: `${cam.x}px ${cam.y}px` }}
      />
      <div className="cpv-world" style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})` }}>
        {page.children.map((id) => {
          const n = doc.nodes[id];
          if (!n) return null;
          const frame = n.type === "frame" && n.visible;
          return (
            <Fragment key={id}>
              {frame && <div className="cpv-frame-shadow" style={shadowStyle(n)} />}
              <Layer doc={doc} id={id} assets={assets} />
            </Fragment>
          );
        })}
      </div>
      {page.children.map((id) => {
        const n = doc.nodes[id];
        if (!n || n.type !== "frame" || !n.visible) return null;
        return (
          <span key={id} className="cpv-frame-name" style={{ left: n.x * cam.zoom + cam.x, top: n.y * cam.zoom + cam.y - 15, maxWidth: Math.max(24, n.w * cam.zoom) }}>
            {n.name}
          </span>
        );
      })}
      {sel && <Selection box={sel} cam={cam} />}
    </div>
  );
}

function shadowStyle(n: DesignNode): CSSProperties {
  const r = "radius" in n ? n.radius : 0;
  return { left: n.x, top: n.y, width: n.w, height: n.h, borderRadius: Array.isArray(r) ? r.map((v) => `${v}px`).join(" ") : r };
}

function Selection({ box, cam }: { box: Box; cam: Camera }) {
  const x = box.x * cam.zoom + cam.x;
  const y = box.y * cam.zoom + cam.y;
  const w = box.w * cam.zoom;
  const h = box.h * cam.zoom;
  return (
    <>
      <div className="cpv-sel" style={{ left: x, top: y, width: w, height: h }}>
        {(["nw", "ne", "sw", "se"] as const).map((c) => (
          <i key={c} data-corner={c} />
        ))}
      </div>
      <span className="cpv-size" style={{ left: x + w / 2, top: y + h + 5 }}>
        {Math.round(box.w)} × {Math.round(box.h)}
      </span>
    </>
  );
}

// --- Layers ---------------------------------------------------------------------------------------

type Row = { id: string; depth: number; open: boolean; kids: boolean };

/**
 * The tree's rows, top of the stack first as the editor lists them: every top-level frame open,
 * deeper layers open only on the way to the selected one; at most `max` rows.
 */
export function layerRows(doc: DesignDoc, page: Page, selected: string | null = null, max = 60): Row[] {
  const path = new Set<string>();
  for (let at = selected ? doc.nodes[selected]?.parent : undefined; at && doc.nodes[at]; at = doc.nodes[at].parent) path.add(at);
  const rows: Row[] = [];
  const add = (id: string, depth: number) => {
    if (rows.length >= max) return;
    const n = doc.nodes[id];
    if (!n) return;
    const kids = n.type === "frame" || n.type === "group" ? n.children : [];
    const open = kids.length > 0 && (depth === 0 || path.has(id));
    rows.push({ id, depth, open, kids: kids.length > 0 });
    if (open) for (let i = kids.length - 1; i >= 0; i--) add(kids[i], depth + 1);
  };
  for (let i = page.children.length - 1; i >= 0; i--) add(page.children[i], 0);
  return rows;
}

/** The layers panel: the page's name, then the tree. */
export function LayerTree({ doc, pageId, selected = null, max }: { doc: DesignDoc; pageId?: string | null; selected?: string | null; max?: number }) {
  const page = previewPage(doc, pageId);
  if (!page) return null;
  return (
    <div className="cpv-layers">
      <div className="cpv-tabs">
        <b>Layers</b>
        <span>References</span>
      </div>
      <div className="cpv-page">
        <Icon name="page" size={13} />
        {page.name}
      </div>
      <div className="cpv-tree">
        {layerRows(doc, page, selected, max).map((r) => {
          const n = doc.nodes[r.id];
          return (
            <div key={r.id} className="cpv-row" style={{ paddingLeft: 6 + r.depth * 14 }} data-selected={r.id === selected || undefined} data-top={r.depth === 0 || undefined}>
              <span className="cpv-twisty">{r.kids && <Icon name={r.open ? "down" : "right"} size={10} />}</span>
              <Icon name={layerIcon(n as { type: string; layout?: { mode: string } })} size={12} />
              <span className="cpv-name">{n.name}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// --- Properties -----------------------------------------------------------------------------------

const n0 = (v: number) => String(Math.round(v * 10) / 10);
const hex = (p: Paint): string => (p.type === "solid" ? p.color.slice(1, 7).toUpperCase() : p.type === "image" ? "Picture" : p.type === "linear" ? "Linear" : "Radial");
const swatch = (p: Paint): string => (p.type === "solid" ? p.color.slice(0, 7) : p.type === "linear" || p.type === "radial" ? (p.stops[0]?.color ?? "#ccc").slice(0, 7) : "#d9d9e0");

/** One layer's properties, as the editor's inspector shows them (read-only). */
export function NodeInspector({ doc, id }: { doc: DesignDoc; id: string }) {
  const n = doc.nodes[id];
  if (!n) return null;
  const fills = "fills" in n ? n.fills.filter((f) => f.visible) : [];
  const stroke = "stroke" in n ? n.stroke : null;
  const radius = "radius" in n ? (Array.isArray(n.radius) ? n.radius.join(" ") : n0(n.radius)) : null;
  const layout = n.type === "frame" && n.layout.mode !== "none" ? n.layout : null;
  const text = n.type === "text" ? n : n.type === "frame" ? n.children.map((c) => doc.nodes[c]).find((c) => c?.type === "text") : undefined;
  return (
    <div className="cpv-inspector">
      <div className="cpv-ins-head">
        <Icon name={layerIcon(n as { type: string; layout?: { mode: string } })} size={13} />
        <b>{n.name}</b>
        <span>{TYPE_NAME[n.type]}</span>
      </div>
      <section>
        <h4>Position</h4>
        <div className="cpv-pair">
          <Field k="X" v={n0(n.x)} />
          <Field k="Y" v={n0(n.y)} />
        </div>
        <div className="cpv-pair">
          <Field k="W" v={n0(n.w)} />
          <Field k="H" v={n0(n.h)} />
        </div>
        {radius !== null && (
          <div className="cpv-pair">
            <Field k="R" v={radius} />
            <Field k="°" v={n0(n.rotation)} />
          </div>
        )}
      </section>
      {layout && (
        <section>
          <h4>Auto layout</h4>
          <div className="cpv-pair">
            <Field k="Dir" v={layout.mode === "row" ? "Row" : "Column"} />
            <Field k="Gap" v={n0(layout.gap)} />
          </div>
        </section>
      )}
      {fills.length > 0 && (
        <section>
          <h4>Fill</h4>
          {fills.slice(0, 2).map((f, i) => (
            <div key={i} className="cpv-paint">
              <i style={{ background: swatch(f) }} />
              <span>{hex(f)}</span>
              <small>{f.type === "image" ? "" : `${Math.round(f.opacity * 100)}%`}</small>
            </div>
          ))}
        </section>
      )}
      {stroke && (
        <section>
          <h4>Stroke</h4>
          <div className="cpv-paint">
            <i style={{ background: stroke.color.slice(0, 7) }} />
            <span>{stroke.color.slice(1, 7).toUpperCase()}</span>
            <small>{n0(stroke.width)}</small>
          </div>
        </section>
      )}
      {text && text.type === "text" && (
        <section>
          <h4>Text</h4>
          <div className="cpv-field cpv-wide">
            <span>{text.font}</span>
          </div>
          <div className="cpv-pair">
            <Field k="Size" v={n0(text.size)} />
            <Field k="Wt" v={String(text.weight)} />
          </div>
        </section>
      )}
    </div>
  );
}

function Field({ k, v }: { k: string; v: string }) {
  return (
    <div className="cpv-field">
      <em>{k}</em>
      <span>{v}</span>
    </div>
  );
}
