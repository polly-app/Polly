// The inspector (right panel): every property of the selection, one or many (values that differ
// show as "Mixed"), and with nothing selected the page and the file's export.

import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { DEVICES, FONTS } from "../../../shared/design/presets";
import { inFlow } from "../../../shared/design/style";
import type { DesignNode, Effect, FrameNode, LineNode, Paint, Radius, Stroke, TextNode } from "../../../shared/design/types";
import type { Controller } from "../controller";
import type { ExportFormat } from "../designApi";
import { union } from "../geom";
import { mergeKey } from "../history";
import { useCtl, useEditor } from "../store";
import { ColorPicker, PaintEditor, paintCss } from "./ColorPicker";
import { IconButton, NumberField, Section, Segmented, Select, useDismiss } from "./fields";
import { FigmaLogo, Icon, layerKind, TYPE_ICON } from "./icons";

type AnyNode = DesignNode & Record<string, unknown>;

/** The shared value of a property across nodes, or null when they differ. */
function common<T>(nodes: DesignNode[], get: (n: AnyNode) => T): T | null {
  if (!nodes.length) return null;
  const first = get(nodes[0] as AnyNode);
  const key = JSON.stringify(first);
  return nodes.every((n) => JSON.stringify(get(n as AnyNode)) === key) ? first : null;
}

const has = <K extends string>(n: DesignNode, k: K): n is DesignNode & Record<K, unknown> => k in n;

export function Inspector() {
  const ctl = useCtl();
  const selection = useEditor((s) => s.selection);
  const doc = useEditor((s) => s.doc);
  const readOnly = useEditor((s) => s.readOnly);
  const tool = useEditor((s) => s.tool);
  // Places and sizes that layout decides (hug, fill, auto layout) are read from the canvas, which
  // is drawn in the same commit as this panel: read them again once it is, or they lag a change.
  const [, remeasure] = useState(0);
  const measured = useRef("");
  useLayoutEffect(() => {
    const key = selection.map((id) => Object.values(ctl.boxOf(id)).join(",")).join(";");
    if (key === measured.current) return;
    measured.current = key;
    remeasure((n) => n + 1);
  });
  const nodes = selection.map((id) => doc.nodes[id]).filter(Boolean);
  if (!nodes.length) return <PageInspector />;
  return (
    <div className="de-inspector" data-readonly={readOnly || undefined}>
      <Header nodes={nodes} />
      {tool === "scale" && !readOnly && <ScaleSection nodes={nodes} />}
      {nodes.every((n) => n.type === "frame" && !doc.nodes[n.parent]) && <FrameSection nodes={nodes as FrameNode[]} />}
      <PositionSection nodes={nodes} />
      {nodes.every((n) => n.type === "frame") && <LayoutSection nodes={nodes as FrameNode[]} />}
      <SizeSection nodes={nodes} />
      <AppearanceSection nodes={nodes} />
      {nodes.some((n) => n.type === "text") && <TextSection nodes={nodes.filter((n): n is TextNode => n.type === "text")} />}
      {nodes.every((n) => has(n, "fills")) && <FillSection nodes={nodes} />}
      {nodes.every((n) => n.type === "vector") && <VectorSection nodes={nodes} />}
      {nodes.every((n) => n.type === "image") && <ImageSection nodes={nodes} />}
      {nodes.every((n) => has(n, "stroke")) && <StrokeSection nodes={nodes} />}
      {nodes.every((n) => n.type !== "group") && <EffectsSection nodes={nodes} />}
      <ExportSection label={nodes.length === 1 ? nodes[0].name : `${nodes.length} layers`} ctl={ctl} />
    </div>
  );
}

function Header({ nodes }: { nodes: DesignNode[] }) {
  const one = nodes.length === 1 ? nodes[0] : null;
  return (
    <div className="de-insp-head" data-kind={one ? layerKind(one) : undefined}>
      <Icon name={one ? TYPE_ICON[one.type] : "layers"} className="de-kind-icon" />
      <span className="de-insp-title">{one ? one.name : `${nodes.length} layers`}</span>
      {one && <span className="de-quiet">{TYPE_WORD[one.type]}</span>}
    </div>
  );
}

const TYPE_WORD: Record<DesignNode["type"], string> = { frame: "Frame", group: "Group", rect: "Rectangle", ellipse: "Ellipse", line: "Line", text: "Text", image: "Picture", vector: "Vector" };

// --- Scale (the K tool) --------------------------------------------------------------------------

const ANCHOR_WORD = [
  ["Top left", "Top", "Top right"],
  ["Left", "Centre", "Right"],
  ["Bottom left", "Bottom", "Bottom right"],
];

/**
 * With the Scale tool: scale the selection by a percentage or to a width or height, from a
 * chosen point. Everything inside scales with it, as dragging a handle with the tool does.
 */
function ScaleSection({ nodes }: { nodes: DesignNode[] }) {
  const ctl = useCtl();
  const [anchor, setAnchor] = useState({ x: 0, y: 0 });
  const ids = nodes.map((n) => n.id);
  const box = ids.length === 1 ? ctl.boxOf(ids[0]) : union(ids.map((id) => ctl.worldBox(id)));
  const line = nodes.every((n) => n.type === "line");
  const round = (v: number) => Math.round(v * 100) / 100;
  const go = (k: number) => ctl.scaleSelection(k, anchor);
  return (
    <Section title="Scale">
      <div className="de-al">
        <div className="de-al-left">
          <div className="de-al-grid" role="grid" aria-label="Scale from" data-anchor="">
            {[0, 0.5, 1].map((gy, row) =>
              [0, 0.5, 1].map((gx, col) => (
                <button key={`${gx}${gy}`} type="button" className="de-al-cell" aria-pressed={anchor.x === gx && anchor.y === gy} title={`Scale from ${ANCHOR_WORD[row][col].toLowerCase()}`} onClick={() => setAnchor({ x: gx, y: gy })}>
                  <i />
                </button>
              )),
            )}
          </div>
        </div>
        <div className="de-al-right">
          <NumberField label={<Icon name="scale" size={13} />} title="Scale by (type 50 for half, 200 for double)" value={100} suffix="%" min={1} max={10000} scrubbable={false} onChange={(v) => go(v / 100)} />
          <div className="de-grid2">
            <NumberField label="W" title="Scale to this width" value={round(box.w)} min={0.01} onChange={(v) => box.w && go(v / box.w)} />
            <NumberField label="H" title={line ? "A line has no height" : "Scale to this height"} value={line ? 0 : round(box.h)} min={0.01} disabled={line || !box.h} onChange={(v) => box.h && go(v / box.h)} />
          </div>
        </div>
      </div>
    </Section>
  );
}

// --- Frame ---------------------------------------------------------------------------------------

function FrameSection({ nodes }: { nodes: FrameNode[] }) {
  const ctl = useCtl();
  const size = common(nodes, (n) => `${n.w}x${n.h}`);
  const device = DEVICES.find((d) => `${d.w}x${d.h}` === size);
  return (
    <Section title="Frame">
      <Select
        value={device?.id ?? "custom"}
        options={[{ value: "custom", label: size ? "Custom size" : "Mixed sizes" }, ...DEVICES.map((d) => ({ value: d.id, label: `${d.name}  ${d.w}×${d.h}` }))]}
        onChange={(v) => v !== "custom" && ctl.setDevice(v)}
        title="Device size"
      />
    </Section>
  );
}

// --- Position -------------------------------------------------------------------------------------

function PositionSection({ nodes }: { nodes: DesignNode[] }) {
  const ctl = useCtl();
  const doc = useEditor((s) => s.doc);
  const flow = nodes.some((n) => inFlow(n, doc.nodes[n.parent]));
  const boxes = nodes.map((n) => ctl.boxOf(n.id));
  const same = (k: "x" | "y") => (boxes.every((b) => b[k] === boxes[0][k]) ? Math.round(boxes[0][k] * 100) / 100 : null);
  const rotation = common(nodes, (n) => n.rotation);
  const canTurn = nodes.every((n) => n.type !== "group");
  // What the align buttons can move: layers placed by X and Y; one layer aligns in its frame,
  // several to each other.
  const free = nodes.filter((n) => !inFlow(n, doc.nodes[n.parent]));
  const alignWhy =
    free.length === 0 ? "Placed by auto layout; change the alignment on its frame" : free.length === 1 && !doc.nodes[free[0].parent] ? "Select two or more layers, or a layer inside a frame" : null;
  const align = (edge: Parameters<Controller["align"]>[0]) => () => ctl.align(edge);
  const alignButton = (icon: string, title: string, edge: Parameters<Controller["align"]>[0]) => (
    <IconButton icon={icon} title={alignWhy ? `${title}: ${alignWhy}` : title} disabled={!!alignWhy} onClick={align(edge)} />
  );
  return (
    <Section title="Position">
      <div className="de-align-row">
        {alignButton("alignLeft", "Align left", "left")}
        {alignButton("alignHCenter", "Align centres horizontally", "hcenter")}
        {alignButton("alignRight", "Align right", "right")}
        {alignButton("alignTop", "Align top", "top")}
        {alignButton("alignVCenter", "Align centres vertically", "vcenter")}
        {alignButton("alignBottom", "Align bottom", "bottom")}
        {nodes.length >= 3 && (
          <>
            <IconButton icon="distH" title="Space evenly across" onClick={() => ctl.distribute("h")} />
            <IconButton icon="distV" title="Space evenly down" onClick={() => ctl.distribute("v")} />
          </>
        )}
      </div>
      <div className="de-grid2">
        <NumberField label="X" value={same("x")} disabled={flow} title={flow ? "Placed by auto layout" : "X"} onChange={(v) => ctl.updateEach(() => ({ x: v }), mergeKey(nodes.map((n) => n.id), ["x"]))} />
        <NumberField label="Y" value={same("y")} disabled={flow} title={flow ? "Placed by auto layout" : "Y"} onChange={(v) => ctl.updateEach(() => ({ y: v }), mergeKey(nodes.map((n) => n.id), ["y"]))} />
        <NumberField label={<Icon name="rotate" size={13} />} value={rotation} suffix="°" disabled={!canTurn} title={canTurn ? "Rotation" : "Groups do not turn; turn the layers inside"} onChange={(v) => ctl.updateSelection({ rotation: v })} />
        <div className="de-btn-pair">
          <IconButton icon="flipH" title="Flip horizontally (Shift H)" active={nodes.every((n) => n.type !== "group" && n.flipX)} onClick={() => ctl.flip("h")} />
          <IconButton icon="flipV" title="Flip vertically (Shift V)" active={nodes.every((n) => n.type !== "group" && n.flipY)} onClick={() => ctl.flip("v")} />
        </div>
      </div>
    </Section>
  );
}

// --- Auto layout -----------------------------------------------------------------------------------

const ALIGN3 = ["start", "center", "end"] as const;

function LayoutSection({ nodes }: { nodes: FrameNode[] }) {
  const ctl = useCtl();
  const ids = nodes.map((n) => n.id);
  const l = <K extends keyof FrameNode["layout"]>(k: K) => common(nodes, (n) => (n as unknown as FrameNode).layout[k]) as FrameNode["layout"][K] | null;
  const mode = l("mode");
  const on = mode === "row" || mode === "column";
  const pad = l("padding");
  const justify = l("justify");
  const align = l("align");
  const clip = common(nodes, (n) => (n as unknown as FrameNode).clip);
  const [split, setSplit] = useState(false);
  const four = split || (!!pad && !(pad[0] === pad[2] && pad[1] === pad[3]));
  const setLayout = (set: Record<string, unknown>) => ctl.updateSelection({ layout: set }, mergeKey(ids, ["layout", ...Object.keys(set)]));
  const auto = justify === "space-between";
  // The grid: across is x, down is y; which of them is the main axis depends on the direction.
  const cell = (gx: number, gy: number) => {
    const main = mode === "column" ? gy : gx;
    const cross = mode === "column" ? gx : gy;
    return { justify: ALIGN3[main], align: ALIGN3[cross] };
  };
  const active = (gx: number, gy: number) => {
    const c = cell(gx, gy);
    const crossOk = align === c.align || (align === "stretch" && c.align === "start");
    return auto ? crossOk : crossOk && justify === c.justify;
  };
  const clipRow = (
    <label className="de-check">
      <input
        type="checkbox"
        checked={!!clip}
        ref={(el) => {
          if (el) el.indeterminate = clip === null;
        }}
        onChange={(e) => ctl.updateSelection({ clip: e.target.checked })}
      />
      Clip content
    </label>
  );
  if (!on && mode !== null)
    return (
      <Section title="Auto layout" action={<IconButton icon="plus" title="Add auto layout (Shift A)" onClick={() => ctl.autoLayout()} />}>
        {clipRow}
      </Section>
    );
  return (
    <Section title="Auto layout" action={<IconButton icon="minus" title="Remove auto layout (Shift A)" onClick={() => setLayout({ mode: "none" })} />}>
      <div className="de-row is-tight">
        <Segmented
          value={on ? (mode as "row" | "column") : null}
          options={[
            { value: "row", icon: "arrowRight", title: "Across" },
            { value: "column", icon: "arrowDown", title: "Down" },
          ]}
          onChange={(v) => setLayout({ mode: v })}
        />
        <span className="de-spacer" />
        <IconButton icon="wrap" title="Wrap onto new lines" active={!!l("wrap")} onClick={() => setLayout({ wrap: !l("wrap") })} />
        <IconButton icon="stretch" title="Stretch layers across" active={align === "stretch"} onClick={() => setLayout({ align: align === "stretch" ? "start" : "stretch" })} />
      </div>
      <div className="de-al">
        <div className="de-al-left">
          <div className="de-al-grid" role="grid" aria-label="Alignment" data-dir={mode ?? "row"} data-auto={auto || undefined}>
            {[0, 1, 2].map((gy) =>
              [0, 1, 2].map((gx) => (
                <button
                  key={`${gx}${gy}`}
                  type="button"
                  className="de-al-cell"
                  aria-pressed={active(gx, gy)}
                  title={`${ALIGN3[gy] === "start" ? "Top" : ALIGN3[gy] === "center" ? "Middle" : "Bottom"} ${ALIGN3[gx] === "start" ? "left" : ALIGN3[gx] === "center" ? "centre" : "right"}`}
                  onClick={() => {
                    const c = cell(gx, gy);
                    setLayout(auto ? { align: c.align } : c);
                  }}
                >
                  <i />
                </button>
              )),
            )}
          </div>
        </div>
        <div className="de-al-right">
          <div className="de-gap-row">
            {auto ? (
              <span className="de-num is-static" title="Space between (Auto)">
                <span className="de-num-label">
                  <Icon name={mode === "column" ? "gapV" : "gapH"} size={13} />
                </span>
                <span className="de-num-text">Auto</span>
              </span>
            ) : (
              <NumberField label={<Icon name={mode === "column" ? "gapV" : "gapH"} size={13} />} title="Gap between layers" value={l("gap")} onChange={(v) => setLayout({ gap: v })} />
            )}
            <IconButton icon="auto" title={auto ? "Fixed gap" : "Auto gap (space between)"} active={auto} onClick={() => setLayout({ justify: auto ? "start" : "space-between" })} />
          </div>
          {four ? (
            <div className="de-grid2">
              {(["Top", "Right", "Bottom", "Left"] as const).map((k, i) => (
                <NumberField key={k} label={k[0]} title={`Padding ${k.toLowerCase()}`} value={pad ? pad[i] : null} min={0} onChange={(v) => setLayout({ padding: (pad ?? [0, 0, 0, 0]).map((p, j) => (j === i ? v : p)) })} />
              ))}
            </div>
          ) : (
            <div className="de-grid2">
              <NumberField label={<Icon name="padH" size={13} />} title="Padding left and right" value={pad && pad[1] === pad[3] ? pad[1] : null} min={0} onChange={(v) => setLayout({ padding: [pad?.[0] ?? 0, v, pad?.[2] ?? 0, v] })} />
              <NumberField label={<Icon name="padV" size={13} />} title="Padding top and bottom" value={pad && pad[0] === pad[2] ? pad[0] : null} min={0} onChange={(v) => setLayout({ padding: [v, pad?.[1] ?? 0, v, pad?.[3] ?? 0] })} />
            </div>
          )}
          <button type="button" className="de-textbtn" onClick={() => setSplit(!four)}>
            <Icon name={four ? "link" : "split"} size={13} />
            {four ? "Link opposite sides" : "Each side"}
          </button>
        </div>
      </div>
      {clipRow}
    </Section>
  );
}

// --- Size -------------------------------------------------------------------------------------------

function SizeSection({ nodes }: { nodes: DesignNode[] }) {
  const ctl = useCtl();
  const doc = useEditor((s) => s.doc);
  const boxes = nodes.map((n) => ctl.boxOf(n.id));
  const same = (k: "w" | "h") => (boxes.every((b) => b[k] === boxes[0][k]) ? Math.round(boxes[0][k] * 100) / 100 : null);
  const flowChild = nodes.every((n) => inFlow(n, doc.nodes[n.parent]));
  const canHug = nodes.every((n) => n.type === "text" || (n.type === "frame" && n.layout.mode !== "none"));
  const anyFlowParent = nodes.every((n) => {
    const p = doc.nodes[n.parent];
    return p?.type === "frame" && p.layout.mode !== "none";
  });
  const sizingH = common(nodes, (n) => n.sizing.h);
  const sizingV = common(nodes, (n) => n.sizing.v);
  const modes = () => [
    { value: "fixed", label: "Fixed" },
    ...(canHug ? [{ value: "hug", label: "Hug" }] : []),
    ...(flowChild ? [{ value: "fill", label: "Fill" }] : []),
  ];
  const setW = (v: number) =>
    ctl.updateEach((n) => {
      const set: Record<string, unknown> = { w: v };
      if (n.sizing.h !== "fixed") set.sizing = { h: "fixed" };
      return set;
    }, mergeKey(nodes.map((n) => n.id), ["w"]));
  const setH = (v: number) =>
    ctl.updateEach((n) => {
      if (n.type === "line") return null;
      const set: Record<string, unknown> = { h: v };
      if (n.sizing.v !== "fixed") set.sizing = { v: "fixed" };
      return set;
    }, mergeKey(nodes.map((n) => n.id), ["h"]));
  const isLine = nodes.every((n) => n.type === "line");
  return (
    <Section title="Size">
      <div className="de-grid2">
        <NumberField label="W" value={same("w")} min={0} onChange={setW} />
        <NumberField label="H" value={isLine ? 0 : same("h")} min={0} disabled={isLine} onChange={setH} />
      </div>
      {(canHug || flowChild) && (
        <div className="de-grid2">
          <Select value={sizingH} options={modes()} title="Width" onChange={(v) => ctl.updateEach((n) => ({ sizing: { h: v }, ...(v === "fixed" ? { w: ctl.boxOf(n.id).w } : {}) }))} />
          <Select value={sizingV} options={modes()} title="Height" onChange={(v) => ctl.updateEach((n) => (n.type === "line" ? null : { sizing: { v }, ...(v === "fixed" ? { h: ctl.boxOf(n.id).h } : {}) }))} />
        </div>
      )}
      {anyFlowParent && (
        <label className="de-check" title="Taken out of the auto layout and placed by X and Y">
          <input
            type="checkbox"
            checked={!!common(nodes, (n) => n.absolute)}
            onChange={(e) =>
              ctl.updateEach((n) => {
                const b = ctl.boxOf(n.id);
                return e.target.checked ? { absolute: true, x: b.x, y: b.y } : { absolute: false };
              })
            }
          />
          Absolute position
        </label>
      )}
    </Section>
  );
}

// --- Appearance -----------------------------------------------------------------------------------

function AppearanceSection({ nodes }: { nodes: DesignNode[] }) {
  const ctl = useCtl();
  const opacity = common(nodes, (n) => n.opacity);
  const withRadius = nodes.every((n) => has(n, "radius"));
  const radius = withRadius ? common(nodes, (n) => n.radius as Radius) : null;
  const [split, setSplit] = useState(false);
  const corners = split || Array.isArray(radius);
  const ids = nodes.map((n) => n.id);
  const setCorner = (i: number, v: number) =>
    ctl.updateEach((n) => {
      const r = (n as { radius: Radius }).radius;
      const list: [number, number, number, number] = Array.isArray(r) ? [...r] : [r, r, r, r];
      list[i] = v;
      return { radius: list.every((x) => x === list[0]) ? list[0] : list };
    }, mergeKey(ids, ["radius"]));
  return (
    <Section title="Appearance">
      <div className={withRadius ? "de-grid2x" : "de-grid2"}>
        <NumberField label={<Icon name="opacity" size={13} />} title="Opacity" value={opacity === null ? null : Math.round(opacity * 100)} min={0} max={100} decimals={0} suffix="%" onChange={(v) => ctl.updateSelection({ opacity: v / 100 })} />
        {withRadius && (
          <>
            {corners ? (
              <span className="de-num is-static" title="Each corner has its own radius">
                <span className="de-num-label">
                  <Icon name="radius" size={13} />
                </span>
                <span className="de-num-text">{radius === null ? "Mixed" : "Per corner"}</span>
              </span>
            ) : (
              <NumberField label={<Icon name="radius" size={13} />} title="Corner radius" value={radius === null || Array.isArray(radius) ? null : radius} min={0} onChange={(v) => ctl.updateSelection({ radius: v }, mergeKey(ids, ["radius"]))} />
            )}
            <IconButton icon="corners" title={corners ? "One radius for all corners" : "Each corner on its own"} active={corners} onClick={() => {
              if (corners && Array.isArray(radius)) ctl.updateSelection({ radius: radius[0] }, mergeKey(ids, ["radius"]));
              setSplit(!corners);
            }} />
          </>
        )}
      </div>
      {withRadius && corners && (
        <div className="de-grid4">
          {["↖", "↗", "↘", "↙"].map((k, i) => (
            <NumberField key={k} label={k} title={["Top left", "Top right", "Bottom right", "Bottom left"][i]} min={0} value={radius === null ? null : Array.isArray(radius) ? radius[i] : radius} onChange={(v) => setCorner(i, v)} />
          ))}
        </div>
      )}
    </Section>
  );
}

// --- Text ------------------------------------------------------------------------------------------

const WEIGHTS = [
  { value: 100, label: "Thin" },
  { value: 200, label: "Extra light" },
  { value: 300, label: "Light" },
  { value: 400, label: "Regular" },
  { value: 500, label: "Medium" },
  { value: 600, label: "Semibold" },
  { value: 700, label: "Bold" },
  { value: 800, label: "Heavy" },
  { value: 900, label: "Black" },
];

function TextSection({ nodes }: { nodes: TextNode[] }) {
  const ctl = useCtl();
  const ids = nodes.map((n) => n.id);
  const v = <K extends keyof TextNode>(k: K) => common(nodes, (n) => (n as unknown as TextNode)[k]);
  const set = (s: Record<string, unknown>) => ctl.updateSelection(s, mergeKey(ids, Object.keys(s)), ids);
  const resize = common(nodes, (n) => (n.sizing.h === "hug" ? "auto-width" : n.sizing.v === "hug" ? "auto-height" : "fixed"));
  return (
    <Section title="Text">
      <Select value={v("font")} options={FONTS.map((f) => ({ value: f.name, label: f.name }))} onChange={(font) => set({ font })} title="Font" />
      <div className="de-grid2">
        <Select value={v("weight")} options={WEIGHTS} onChange={(weight) => set({ weight })} title="Weight" />
        <NumberField label="Size" value={v("size")} min={1} max={1000} onChange={(size) => set({ size })} />
      </div>
      <div className="de-grid2">
        <NumberField label="Line" title="Line height (0 is automatic)" value={v("lineHeight")} min={0} onChange={(lineHeight) => set({ lineHeight })} />
        <NumberField label="Letter" title="Letter spacing" value={v("letterSpacing")} min={-100} max={100} step={0.1} onChange={(letterSpacing) => set({ letterSpacing })} />
      </div>
      <div className="de-row">
        <Segmented
          value={v("align")}
          options={[
            { value: "left", icon: "textLeft", title: "Align left" },
            { value: "center", icon: "textCenter", title: "Centre" },
            { value: "right", icon: "textRight", title: "Align right" },
            { value: "justify", icon: "textJustify", title: "Justify" },
          ]}
          onChange={(align) => set({ align })}
        />
        <Segmented
          value={v("valign")}
          options={[
            { value: "top", icon: "vTop", title: "Top" },
            { value: "middle", icon: "vMiddle", title: "Middle" },
            { value: "bottom", icon: "vBottom", title: "Bottom" },
          ]}
          onChange={(valign) => set({ valign })}
        />
      </div>
      <div className="de-row">
        <Segmented
          value={v("decoration")}
          options={[
            { value: "none", label: "—", title: "No line" },
            { value: "underline", icon: "underline", title: "Underline" },
            { value: "strike", icon: "strike", title: "Strikethrough" },
          ]}
          onChange={(decoration) => set({ decoration })}
        />
        <Select
          value={v("case")}
          title="Case"
          options={[
            { value: "none", label: "As typed" },
            { value: "upper", label: "UPPER" },
            { value: "lower", label: "lower" },
            { value: "title", label: "Title Case" },
          ]}
          onChange={(c) => set({ case: c })}
        />
      </div>
      <div className="de-row">
        <Segmented
          value={resize}
          options={[
            { value: "auto-width", label: "Auto width", title: "Grows sideways with the words" },
            { value: "auto-height", label: "Auto height", title: "Wraps at its width, grows down" },
            { value: "fixed", label: "Fixed", title: "Keeps its size" },
          ]}
          onChange={(r) =>
            ctl.updateEach((n) => {
              const b = ctl.boxOf(n.id);
              if (r === "auto-width") return { sizing: { h: "hug", v: "hug" } };
              if (r === "auto-height") return { sizing: { h: "fixed", v: "hug" }, w: b.w };
              return { sizing: { h: "fixed", v: "fixed" }, w: b.w, h: b.h };
            }, undefined, ids)
          }
        />
      </div>
      <PaintList nodes={nodes} title="Colour" textOnly />
    </Section>
  );
}

// --- Fills ------------------------------------------------------------------------------------------

function FillSection({ nodes }: { nodes: DesignNode[] }) {
  if (nodes.every((n) => n.type === "text")) return null;
  return <PaintList nodes={nodes.filter((n) => n.type !== "text")} title="Fill" />;
}

function PaintList({ nodes, title, textOnly }: { nodes: DesignNode[]; title: string; textOnly?: boolean }) {
  const ctl = useCtl();
  const ids = nodes.map((n) => n.id);
  const fills = common(nodes, (n) => (n as unknown as { fills: Paint[] }).fills);
  const key = mergeKey(ids, ["fills"]);
  const write = (next: (old: Paint[]) => Paint[], final = true) => {
    const ops = nodes.map((n) => ({ op: "update" as const, id: n.id, set: { fills: next((n as unknown as { fills: Paint[] }).fills) } }));
    if (final) ctl.commit(ops, { key });
    else ctl.preview(ops);
  };
  const add = () => write((old) => [...old, { type: "solid", color: textOnly ? "#000000" : old.length ? "#3d3d3d" : "#d9d9d9", opacity: 1, visible: true }]);
  if (fills === null) {
    return (
      <Section title={textOnly ? "" : title} action={<IconButton icon="plus" title="Replace with one fill" onClick={() => write(() => [{ type: "solid", color: "#d9d9d9", opacity: 1, visible: true }])} />}>
        <p className="de-quiet">Mixed fills. Add one to replace them all.</p>
      </Section>
    );
  }
  const list = (
    <div className="de-paints">
      {[...fills.keys()].reverse().map((i) => (
        <PaintRow
          key={i}
          paint={fills[i]}
          allowImage={!textOnly}
          onChange={(p, final) => write((old) => old.map((x, j) => (j === i ? p : x)), final)}
          onRemove={() => write((old) => old.filter((_x, j) => j !== i))}
        />
      ))}
    </div>
  );
  if (textOnly)
    return (
      <div className="de-subsection">
        <div className="de-subhead">
          <span>{title}</span>
          <IconButton icon="plus" title="Add colour" onClick={add} />
        </div>
        {list}
      </div>
    );
  return (
    <Section title={title} action={<IconButton icon="plus" title="Add fill" onClick={add} />} open={fills.length > 0}>
      {list}
    </Section>
  );
}

function PaintRow({ paint, onChange, onRemove, allowImage }: { paint: Paint; onChange(p: Paint, final: boolean): void; onRemove(): void; allowImage: boolean }) {
  const ctl = useCtl();
  const [open, setOpen] = useState<DOMRect | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const label = paint.type === "solid" ? paint.color.slice(1, 7).toUpperCase() : paint.type === "linear" ? "Linear" : paint.type === "radial" ? "Radial" : "Picture";
  const pickImage = () => file.current?.click();
  return (
    <div className="de-paint" data-hidden={!paint.visible || undefined}>
      <button type="button" className="de-swatch-btn" title="Edit" onClick={(e) => setOpen(open ? null : (e.currentTarget as HTMLElement).getBoundingClientRect())}>
        <span className="de-swatch" style={{ background: paintCss(paint, ctl.assetUrl), opacity: "opacity" in paint ? paint.opacity : 1 }} />
      </button>
      <span className="de-paint-label">{label}</span>
      {"opacity" in paint && (
        <NumberField value={Math.round(paint.opacity * 100)} min={0} max={100} decimals={0} suffix="%" title="Opacity" onChange={(v) => onChange({ ...paint, opacity: v / 100 }, true)} />
      )}
      <IconButton icon={paint.visible ? "eye" : "eyeOff"} title={paint.visible ? "Hide" : "Show"} onClick={() => onChange({ ...paint, visible: !paint.visible }, true)} />
      <IconButton icon="minus" title="Remove" onClick={onRemove} />
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            const info = await ctl.api.upload(ctl.itemId, f, f.name);
            onChange({ type: "image", asset: info.asset, fit: "cover", visible: true }, true);
          } catch (err) {
            ctl.notice(err instanceof Error ? err.message : "That picture could not be added.");
          }
        }}
      />
      {open && (
        <Popover anchor={open} onClose={() => setOpen(null)}>
          <PaintEditor paint={paint} onChange={onChange} allowImage={allowImage} onPickImage={pickImage} />
        </Popover>
      )}
    </div>
  );
}

/** A floating panel beside the inspector, anchored to a control. */
export function Popover({ anchor, onClose, children, width = 248 }: { anchor: DOMRect; onClose(): void; children: ReactNode; width?: number }) {
  const ctl = useCtl();
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    // A drag that ended outside leaves a preview; keep what was shown.
    const pending = ctl.previewOps();
    if (pending.length) ctl.commit(pending);
    onClose();
  }, [ctl, onClose]);
  useDismiss(ref, close);
  // Beside the inspector, kept inside the window once its height is known (and as it grows).
  const [top, setTop] = useState(() => Math.max(12, anchor.top - 60));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setTop(Math.max(12, Math.min(anchor.top - 60, window.innerHeight - el.offsetHeight - 12)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [anchor]);
  const left = Math.max(12, Math.min(anchor.left - width - 14, window.innerWidth - width - 12));
  return (
    <div ref={ref} className="de-pop de-popover" style={{ top, left, width, maxHeight: "calc(100vh - 24px)", overflow: "auto" }} onPointerDown={(e) => e.stopPropagation()}>
      {children}
    </div>
  );
}

// --- Vector and image ----------------------------------------------------------------------------

function VectorSection({ nodes }: { nodes: DesignNode[] }) {
  const ctl = useCtl();
  const color = common(nodes, (n) => n.color as string);
  const [open, setOpen] = useState<DOMRect | null>(null);
  const ids = nodes.map((n) => n.id);
  return (
    <Section title="Icon colour">
      <div className="de-paint">
        <button type="button" className="de-swatch-btn" onClick={(e) => setOpen(open ? null : (e.currentTarget as HTMLElement).getBoundingClientRect())}>
          <span className="de-swatch" style={{ background: color ?? "#888" }} />
        </button>
        <span className="de-paint-label">{color ? color.slice(1, 7).toUpperCase() : "Mixed"}</span>
      </div>
      {open && (
        <Popover anchor={open} onClose={() => setOpen(null)}>
          <ColorPicker
            color={(color ?? "#000000").slice(0, 7)}
            alpha={1}
            onChange={(hex, _a, final) => {
              const ops = ids.map((id) => ({ op: "update" as const, id, set: { color: hex } }));
              if (final) ctl.commit(ops, { key: mergeKey(ids, ["color"]) });
              else ctl.preview(ops);
            }}
          />
        </Popover>
      )}
    </Section>
  );
}

function ImageSection({ nodes }: { nodes: DesignNode[] }) {
  const ctl = useCtl();
  const fit = common(nodes, (n) => n.fit as string);
  const file = useRef<HTMLInputElement>(null);
  return (
    <Section title="Picture">
      <div className="de-grid2">
        <Select
          value={fit}
          options={[
            { value: "cover", label: "Fill (crop)" },
            { value: "contain", label: "Fit" },
            { value: "fill", label: "Stretch" },
          ]}
          onChange={(v) => ctl.updateSelection({ fit: v })}
        />
        <button type="button" className="de-btn" onClick={() => file.current?.click()}>
          <Icon name="image" /> Replace
        </button>
      </div>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            const info = await ctl.api.upload(ctl.itemId, f, f.name);
            ctl.updateSelection({ asset: info.asset });
          } catch (err) {
            ctl.notice(err instanceof Error ? err.message : "That picture could not be added.");
          }
        }}
      />
    </Section>
  );
}

// --- Stroke ------------------------------------------------------------------------------------------

function StrokeSection({ nodes }: { nodes: DesignNode[] }) {
  const ctl = useCtl();
  const stroke = common(nodes, (n) => n.stroke as Stroke | null);
  const mixed = stroke === null && !nodes.every((n) => (n as unknown as { stroke: Stroke | null }).stroke === null);
  const [open, setOpen] = useState<DOMRect | null>(null);
  const ids = nodes.map((n) => n.id);
  const set = (s: Partial<Stroke> | null, final = true) => {
    const ops = ids.map((id) => ({ op: "update" as const, id, set: { stroke: s } }));
    if (final) ctl.commit(ops, { key: mergeKey(ids, ["stroke", ...Object.keys(s ?? {})]) });
    else ctl.preview(ops);
  };
  const lines = nodes.every((n) => n.type === "line");
  return (
    <Section
      title="Stroke"
      open={!!stroke || mixed}
      action={stroke || mixed ? lines ? undefined : <IconButton icon="minus" title="Remove stroke" onClick={() => set(null)} /> : <IconButton icon="plus" title="Add stroke" onClick={() => set({ color: "#000000", width: 1, align: "inside", dashed: false })} />}
    >
      {mixed && !stroke && <p className="de-quiet">Mixed strokes.</p>}
      {stroke && (
        <>
          <div className="de-paint">
            <button type="button" className="de-swatch-btn" onClick={(e) => setOpen(open ? null : (e.currentTarget as HTMLElement).getBoundingClientRect())}>
              <span className="de-swatch" style={{ background: stroke.color }} />
            </button>
            <span className="de-paint-label">{stroke.color.slice(1, 7).toUpperCase()}</span>
            <NumberField label="W" title="Width" value={stroke.width} min={0} onChange={(width) => set({ width })} />
          </div>
          <div className="de-grid2">
            {!lines && (
              <Select
                value={stroke.align}
                title="Position"
                options={[
                  { value: "inside", label: "Inside" },
                  { value: "center", label: "Centre" },
                  { value: "outside", label: "Outside" },
                ]}
                onChange={(align) => set({ align })}
              />
            )}
            <label className="de-check">
              <input type="checkbox" checked={stroke.dashed} onChange={(e) => set({ dashed: e.target.checked })} />
              Dashed
            </label>
          </div>
          {lines && <LineEnds nodes={nodes as LineNode[]} />}
          {open && (
            <Popover anchor={open} onClose={() => setOpen(null)}>
              <ColorPicker color={stroke.color.slice(0, 7)} alpha={stroke.color.length === 9 ? parseInt(stroke.color.slice(7), 16) / 255 : 1} onChange={(hex, a, final) => set({ color: a >= 1 ? hex : hex + Math.round(a * 255).toString(16).padStart(2, "0") }, final)} />
            </Popover>
          )}
        </>
      )}
    </Section>
  );
}

function LineEnds({ nodes }: { nodes: LineNode[] }) {
  const ctl = useCtl();
  const start = common(nodes, (n) => n.arrowStart as string);
  const end = common(nodes, (n) => n.arrowEnd as string);
  const opts = [
    { value: "none", label: "No arrow" },
    { value: "arrow", label: "Arrow" },
  ];
  return (
    <div className="de-grid2">
      <Select value={start} options={opts} title="Start" onChange={(v) => ctl.updateSelection({ arrowStart: v })} />
      <Select value={end} options={opts} title="End" onChange={(v) => ctl.updateSelection({ arrowEnd: v })} />
    </div>
  );
}

// --- Effects ---------------------------------------------------------------------------------------

const EFFECT_NAMES: Record<Effect["type"], string> = { "drop-shadow": "Drop shadow", "inner-shadow": "Inner shadow", "layer-blur": "Layer blur", "background-blur": "Background blur" };

function EffectsSection({ nodes }: { nodes: DesignNode[] }) {
  const ctl = useCtl();
  const effects = common(nodes, (n) => n.effects as Effect[]);
  const ids = nodes.map((n) => n.id);
  const write = (next: Effect[], final = true) => {
    const ops = ids.map((id) => ({ op: "update" as const, id, set: { effects: next } }));
    if (final) ctl.commit(ops, { key: mergeKey(ids, ["effects"]) });
    else ctl.preview(ops);
  };
  const add = () => write([...(effects ?? []), { type: "drop-shadow", x: 0, y: 4, blur: 12, spread: 0, color: "#0000001f", visible: true }]);
  return (
    <Section title="Effects" open={!!effects?.length || effects === null} action={<IconButton icon="plus" title="Add effect" onClick={add} />}>
      {effects === null && <p className="de-quiet">Mixed effects. Add one to replace them all.</p>}
      {effects?.map((e, i) => (
        <EffectRow key={i} effect={e} onChange={(x, final) => write(effects.map((y, j) => (j === i ? x : y)), final)} onRemove={() => write(effects.filter((_y, j) => j !== i))} />
      ))}
    </Section>
  );
}

function EffectRow({ effect, onChange, onRemove }: { effect: Effect; onChange(e: Effect, final: boolean): void; onRemove(): void }) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<DOMRect | null>(null);
  const shadow = effect.type === "drop-shadow" || effect.type === "inner-shadow";
  return (
    <div className="de-effect" data-hidden={!effect.visible || undefined}>
      <div className="de-paint">
        <IconButton icon={open ? "down" : "right"} title={open ? "Fold" : "Edit"} onClick={() => setOpen(!open)} size={14} />
        <Select
          value={effect.type}
          options={(Object.keys(EFFECT_NAMES) as Effect["type"][]).map((t) => ({ value: t, label: EFFECT_NAMES[t] }))}
          onChange={(t) =>
            onChange(
              t === "layer-blur" || t === "background-blur" ? { type: t, blur: "blur" in effect ? effect.blur : 8, visible: effect.visible } : { type: t, x: 0, y: 4, blur: 12, spread: 0, color: "#0000001f", ...(shadow ? effect : {}), visible: effect.visible } as Effect,
              true,
            )
          }
        />
        <IconButton icon={effect.visible ? "eye" : "eyeOff"} title={effect.visible ? "Hide" : "Show"} onClick={() => onChange({ ...effect, visible: !effect.visible }, true)} />
        <IconButton icon="minus" title="Remove" onClick={onRemove} />
      </div>
      {open && (
        <div className="de-grid2 de-effect-body">
          {shadow && (
            <>
              <NumberField label="X" value={effect.x} onChange={(x) => onChange({ ...effect, x }, true)} />
              <NumberField label="Y" value={effect.y} onChange={(y) => onChange({ ...effect, y }, true)} />
            </>
          )}
          <NumberField label="Blur" value={effect.blur} min={0} onChange={(blur) => onChange({ ...effect, blur }, true)} />
          {shadow && <NumberField label="Spread" value={effect.spread} onChange={(spread) => onChange({ ...effect, spread }, true)} />}
          {shadow && (
            <div className="de-paint">
              <button type="button" className="de-swatch-btn" onClick={(e) => setPick(pick ? null : (e.currentTarget as HTMLElement).getBoundingClientRect())}>
                <span className="de-swatch" style={{ background: effect.color }} />
              </button>
              <span className="de-paint-label">{effect.color.slice(1).toUpperCase()}</span>
            </div>
          )}
        </div>
      )}
      {pick && shadow && (
        <Popover anchor={pick} onClose={() => setPick(null)}>
          <ColorPicker
            color={effect.color.slice(0, 7)}
            alpha={effect.color.length === 9 ? parseInt(effect.color.slice(7), 16) / 255 : 1}
            onChange={(hex, a, final) => onChange({ ...effect, color: a >= 1 ? hex : hex + Math.round(a * 255).toString(16).padStart(2, "0") }, final)}
          />
        </Popover>
      )}
    </div>
  );
}

// --- Export --------------------------------------------------------------------------------------------

function ExportSection({ label, ctl }: { label: string; ctl: Controller }) {
  const [format, setFormat] = useState<ExportFormat | "svg">("png");
  const [scale, setScale] = useState<1 | 2 | 3>(2);
  return (
    <Section title="Export">
      <div className="de-grid2">
        <Select
          value={format}
          options={[
            { value: "png", label: "PNG" },
            { value: "svg", label: "SVG" },
            { value: "pdf", label: "PDF" },
            { value: "html", label: "HTML" },
          ]}
          onChange={(v) => setFormat(v as ExportFormat | "svg")}
        />
        {format === "png" ? (
          <Select
            value={scale}
            options={[
              { value: 1, label: "1x" },
              { value: 2, label: "2x" },
              { value: 3, label: "3x" },
            ]}
            onChange={(v) => setScale(v as 1 | 2 | 3)}
          />
        ) : (
          <span />
        )}
      </div>
      <button type="button" className="de-btn is-full" title={`Export ${label}`} onClick={() => void (format === "svg" ? ctl.downloadSvg() : ctl.exportAs(format, scale))}>
        <Icon name="download" /> <span className="de-ellipsis">Export {label}</span>
      </button>
      <button type="button" className="de-btn is-full" title="Puts SVG on the clipboard; Cmd+V in Figma makes editable layers" onClick={() => void ctl.copySvg()}>
        <FigmaLogo /> Copy for Figma
      </button>
    </Section>
  );
}

// --- Nothing selected ------------------------------------------------------------------------------

function PageInspector() {
  const ctl = useCtl();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.pageId);
  const comments = useEditor((s) => s.comments);
  const [open, setOpen] = useState<DOMRect | null>(null);
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) return null;
  const frames = page.children.filter((id) => doc.nodes[id]?.type === "frame");
  const layers = Object.keys(doc.nodes).length;
  const openComments = comments.filter((c) => c.state === "open").length;
  const stats: [string, string | number, (() => void) | null][] = [
    ["Pages", doc.pages.length, null],
    ["Frames on this page", frames.length, frames.length ? () => ctl.fitAll() : null],
    ["Layers in the file", layers, null],
    ["Open comments", openComments, () => ctl.store.set({ commentsOpen: true })],
    ["References", doc.references.length, () => ctl.store.set({ leftTab: "references" })],
  ];
  return (
    <div className="de-inspector">
      <div className="de-insp-head">
        <Icon name="page" className="de-kind-icon" />
        <span className="de-insp-title" title={page.name}>
          {page.name}
        </span>
        <span className="de-quiet">Page</span>
      </div>
      <Section title="This file">
        <dl className="de-stats">
          {stats.map(([k, v, go]) => (
            <div key={k} className="de-stat">
              <dt>{k}</dt>
              <dd>{go ? <button type="button" className="de-textbtn" onClick={go}>{v}</button> : v}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section title="Frames">
        {frames.length ? (
          <ul className="de-frame-list">
            {frames.map((id) => (
              <li key={id}>
                <button type="button" className="de-frame-link" title={doc.nodes[id].name} onClick={() => { ctl.select([id]); ctl.reveal(id); }}>
                  <Icon name={TYPE_ICON.frame} size={14} />
                  <span className="de-ellipsis">{doc.nodes[id].name}</span>
                  <span className="de-quiet">{Math.round(doc.nodes[id].w)}×{Math.round(doc.nodes[id].h)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="de-quiet">No frames yet. Press F and click to add one.</p>
        )}
      </Section>
      <Section title="Page">
        <div className="de-paint">
          <button type="button" className="de-swatch-btn" title="Background colour" onClick={(e) => setOpen(open ? null : (e.currentTarget as HTMLElement).getBoundingClientRect())}>
            <span className="de-swatch" style={{ background: page.background }} />
          </button>
          <span className="de-paint-label">{page.background.slice(1).toUpperCase()}</span>
          <span className="de-quiet">Background</span>
        </div>
        {open && (
          <Popover anchor={open} onClose={() => setOpen(null)}>
            <ColorPicker
              color={page.background.slice(0, 7)}
              alpha={1}
              onChange={(hex, _a, final) => {
                const ops = [{ op: "page.update" as const, id: page.id, set: { background: hex } }];
                if (final) ctl.commit(ops, { key: `page:${page.id}:background` });
                else ctl.preview(ops);
              }}
            />
          </Popover>
        )}
      </Section>
      <Section title="Export">
        <button type="button" className="de-btn is-full" onClick={() => void ctl.copySvg()} title="The first frame as SVG on the clipboard, for Figma" disabled={!frames.length}>
          <FigmaLogo /> Copy first frame for Figma
        </button>
        <button type="button" className="de-btn is-full" onClick={() => void ctl.exportAs("png", 2)} disabled={!frames.length}>
          <Icon name="image" /> First frame as PNG
        </button>
        <button type="button" className="de-btn is-full" onClick={() => void ctl.exportAs("json")}>
          <Icon name="braces" /> Design file (JSON)
        </button>
      </Section>
    </div>
  );
}
