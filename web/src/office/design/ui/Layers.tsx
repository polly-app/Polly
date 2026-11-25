// The left panel: pages (add, rename, reorder, delete) and the layer tree (type icons, expand,
// rename by double-click, show and hide, lock, drag to reorder and to put a layer into a frame
// or group), kept in step with the canvas selection.

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { childrenOf, isWithin, normalAngle } from "../../../shared/design/ops";
import { angleOf, IDENTITY } from "../geom";
import { inFlow } from "../../../shared/design/style";
import type { DesignDoc, Op } from "../../../shared/design/types";
import { r2 } from "../controller";
import { roots } from "../hit";
import { useCtl, useEditor } from "../store";
import { IconButton } from "./fields";
import { Icon, layerIcon, layerKind } from "./icons";

const LAYER_MIME = "application/x-polly-design-layers";
const PAGE_MIME = "application/x-polly-design-page";

export function Pages() {
  const ctl = useCtl();
  const pages = useEditor((s) => s.doc.pages);
  const pageId = useEditor((s) => s.pageId);
  const readOnly = useEditor((s) => s.readOnly);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null);
  const [folded, setFolded] = useState(false);
  return (
    <div className="de-pages">
      <div className="de-panel-head">
        <button type="button" className="de-fold" onClick={() => setFolded(!folded)}>
          <Icon name={folded ? "right" : "down"} size={12} />
          Pages
        </button>
        {!readOnly && (
          <IconButton
            icon="plus"
            title="Add page"
            onClick={() => {
              const ids = ctl.commit([{ op: "page.create", page: { id: "$p", name: `Page ${pages.length + 1}` } }]);
              if (ids?.$p) {
                ctl.setPage(ids.$p);
                setRenaming(ids.$p);
              }
            }}
          />
        )}
      </div>
      {!folded && (
        <ul className="de-page-list">
          {pages.map((p, i) => (
            <li
              key={p.id}
              className="de-page"
              aria-selected={p.id === pageId}
              data-drop={over?.id === p.id ? (over.after ? "after" : "before") : undefined}
              draggable={!readOnly && renaming !== p.id}
              onDragStart={(e) => e.dataTransfer.setData(PAGE_MIME, p.id)}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes(PAGE_MIME)) return;
                e.preventDefault();
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setOver({ id: p.id, after: e.clientY > r.top + r.height / 2 });
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                const id = e.dataTransfer.getData(PAGE_MIME);
                setOver(null);
                if (!id || id === p.id) return;
                const from = pages.findIndex((x) => x.id === id);
                let to = i + (over?.after ? 1 : 0);
                if (from < to) to--;
                ctl.commit([{ op: "page.move", id, index: to }]);
              }}
              onClick={() => p.id !== pageId && ctl.setPage(p.id)}
              onDoubleClick={() => !readOnly && setRenaming(p.id)}
            >
              <Icon name="page" size={14} />
              {renaming === p.id ? (
                <RenameInput
                  value={p.name}
                  onDone={(name) => {
                    setRenaming(null);
                    if (name !== null && name.trim() && name !== p.name) ctl.commit([{ op: "page.update", id: p.id, set: { name: name.trim() } }]);
                  }}
                />
              ) : (
                <span className="de-row-name">{p.name}</span>
              )}
              {!readOnly && pages.length > 1 && renaming !== p.id && (
                <IconButton
                  icon="trash"
                  title="Delete page"
                  size={14}
                  className="de-row-act"
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = pages.find((x) => x.id !== p.id)!;
                    if (p.id === pageId) ctl.setPage(next.id);
                    if (ctl.commit([{ op: "page.delete", id: p.id }])) ctl.notice(`Deleted ${p.name}. Undo brings it back.`);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RenameInput({ value, onDone }: { value: string; onDone(v: string | null): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      ref={ref}
      className="de-rename"
      defaultValue={value}
      spellCheck={false}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish((e.target as HTMLInputElement).value);
        if (e.key === "Escape") finish(null);
      }}
    />
  );
}

type DropAt = { id: string; where: "before" | "after" | "inside" };

export function Layers() {
  const ctl = useCtl();
  const pageId = useEditor((s) => s.pageId);
  const page = useEditor((s) => s.doc.pages.find((p) => p.id === s.pageId));
  const selection = useEditor((s) => s.selection);
  const doc = useEditor((s) => s.doc);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [drop, setDrop] = useState<DropAt | null>(null);
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  // The selection's parents, tinted faintly.
  const ancestors = useMemo(() => {
    const out = new Set<string>();
    for (const id of selection) for (let at = doc.nodes[id]?.parent; at && doc.nodes[at]; at = doc.nodes[at].parent) out.add(at);
    return out;
  }, [selection, doc]);

  // Keep the selection's ancestors open and the first selected row in view.
  useEffect(() => {
    if (!selection.length) return;
    setOpen((o) => {
      const next = new Set(o);
      let changed = false;
      for (const id of selection)
        for (let at = doc.nodes[id]?.parent; at && doc.nodes[at]; at = doc.nodes[at].parent)
          if (!next.has(at)) {
            next.add(at);
            changed = true;
          }
      return changed ? next : o;
    });
    requestAnimationFrame(() => list.current?.querySelector(`[data-row="${CSS.escape(selection[0])}"]`)?.scrollIntoView({ block: "nearest" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);

  // Open the screens of a page the first time it shows.
  useEffect(() => {
    setOpen((o) => {
      const next = new Set(o);
      for (const id of page?.children ?? []) if (doc.nodes[id]?.type === "frame") next.add(id);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);

  const rows = useMemo(() => {
    const out: { id: string; depth: number }[] = [];
    const walk = (ids: string[], depth: number) => {
      for (const id of [...ids].reverse()) {
        const n = doc.nodes[id];
        if (!n) continue;
        out.push({ id, depth });
        if ((n.type === "frame" || n.type === "group") && open.has(id)) walk(n.children, depth + 1);
      }
    };
    const q = query.trim().toLowerCase();
    if (q) {
      // Filtering: every matching layer on the page, flat, in the tree's order.
      const all: { id: string; depth: number }[] = [];
      const every = (ids: string[]) => {
        for (const id of [...ids].reverse()) {
          const n = doc.nodes[id];
          if (!n) continue;
          if (n.name.toLowerCase().includes(q) || (n.type === "text" && n.text.toLowerCase().includes(q))) all.push({ id, depth: 0 });
          if (n.type === "frame" || n.type === "group") every(n.children);
        }
      };
      every(page?.children ?? []);
      return all;
    }
    walk(page?.children ?? [], 0);
    return out;
  }, [doc, page, open, query]);

  const onDrop = (at: DropAt, ids: string[]) => {
    const d = ctl.doc;
    const target = d.nodes[at.id];
    if (!target) return;
    const moving = roots(d, ids).filter((id) => !isWithin(d, at.id, id));
    if (!moving.length) return;
    const parent = at.where === "inside" ? at.id : target.parent;
    const without = (childrenOf(d, parent) ?? []).filter((c) => !moving.includes(c));
    const index = at.where === "inside" ? without.length : without.indexOf(at.id) + (at.where === "before" ? 1 : 0);
    // Keep the dragged layers in their current back-to-front order.
    const order = (id: string) => (childrenOf(d, d.nodes[id].parent) ?? []).indexOf(id);
    moving.sort((a, b) => order(a) - order(b));
    const ops: Op[] = [];
    for (const id of moving) {
      const n = d.nodes[id];
      if (n.parent === parent) continue;
      const b = ctl.boxOf(id);
      const p = ctl.placeAt(parent, ctl.worldCentre(id), b.w, b.h);
      ops.push({ op: "move", id, parent });
      const set: Record<string, unknown> = { x: p.x, y: p.y };
      const turn = normalAngle(n.rotation + angleOf(ctl.parentMatrix(id)) - angleOf(d.nodes[parent] ? ctl.worldMatrix(parent) : IDENTITY));
      if (n.type !== "group" && Math.abs(turn - n.rotation) > 0.01) set.rotation = r2(turn);
      if (inFlow(n, d.nodes[n.parent])) Object.assign(set, { w: r2(b.w), ...(n.type === "line" ? {} : { h: r2(b.h) }) });
      ops.push({ op: "update", id, set });
    }
    ops.push({ op: "reorder", parent, children: [...without.slice(0, index), ...moving, ...without.slice(index)] });
    ctl.commit(ops, { select: moving });
  };

  return (
    <div className="de-layers" ref={list} onPointerLeave={() => ctl.store.set({ hover: null })}>
      <div className="de-panel-head">
        <span className="de-panel-title">Layers</span>
      </div>
      <label className="de-filter">
        <Icon name="search" size={13} />
        <input
          className="de-filter-input"
          placeholder="Find a layer"
          value={query}
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setQuery("");
              (e.target as HTMLInputElement).blur();
            }
            if (e.key === "Enter" && rows[0]) {
              ctl.select([rows[0].id]);
              ctl.reveal(rows[0].id);
            }
          }}
        />
        {query && <IconButton icon="x" title="Clear" size={12} onClick={() => setQuery("")} />}
      </label>
      {!rows.length && <p className="de-empty">{query ? `No layer is called "${query}".` : "No layers on this page yet. Press F to add a frame."}</p>}
      <div className="de-tree" role="tree">
        {rows.map((r) => (
          <LayerRow
            key={r.id}
            id={r.id}
            depth={r.depth}
            open={open.has(r.id)}
            selected={selection.includes(r.id)}
            ancestor={ancestors.has(r.id)}
            path={query ? pathOf(doc, r.id) : ""}
            drop={drop?.id === r.id ? drop.where : null}
            onToggle={() =>
              setOpen((o) => {
                const next = new Set(o);
                if (next.has(r.id)) next.delete(r.id);
                else next.add(r.id);
                return next;
              })
            }
            setDrop={setDrop}
            onDrop={onDrop}
          />
        ))}
      </div>
    </div>
  );
}

const LayerRow = memo(function LayerRow({
  id,
  depth,
  open,
  selected,
  ancestor,
  path,
  drop,
  onToggle,
  setDrop,
  onDrop,
}: {
  id: string;
  depth: number;
  open: boolean;
  selected: boolean;
  ancestor: boolean;
  path: string;
  drop: DropAt["where"] | null;
  onToggle(): void;
  setDrop(d: DropAt | null): void;
  onDrop(at: DropAt, ids: string[]): void;
}) {
  const ctl = useCtl();
  const node = useEditor((s) => s.doc.nodes[id]);
  const renaming = useEditor((s) => s.renaming === id);
  const hovered = useEditor((s) => s.hover === id);
  const readOnly = useEditor((s) => s.readOnly);
  // Layers an agent just changed carry its colour for a moment.
  const flashing = useEditor((s) => s.flashes.find((f) => f.ids.includes(id))?.color ?? null);
  if (!node) return null;
  const container = node.type === "frame" || node.type === "group";
  const hasKids = container && node.children.length > 0;
  return (
    <div
      className="de-layer"
      role="treeitem"
      aria-selected={selected}
      aria-expanded={hasKids ? open : undefined}
      data-row={id}
      data-hidden={!node.visible || undefined}
      data-locked={node.locked || undefined}
      data-hover={hovered || undefined}
      data-flash={flashing || undefined}
      data-inner={!selected && ancestor ? "" : undefined}
      data-drop={drop ?? undefined}
      title={node.name}
      style={{ paddingLeft: 8 + depth * 14, ["--indent" as string]: `${8 + depth * 14 + 18}px`, ...(flashing ? { ["--agent" as string]: flashing } : {}) }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!ctl.state.selection.includes(id)) ctl.select([id]);
        ctl.store.set({ contextMenu: { x: e.clientX, y: e.clientY } });
      }}
      draggable={!readOnly && !renaming}
      onDragStart={(e) => {
        const ids = ctl.state.selection.includes(id) ? ctl.state.selection : [id];
        e.dataTransfer.setData(LAYER_MIME, JSON.stringify(ids));
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(LAYER_MIME)) return;
        e.preventDefault();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const y = (e.clientY - r.top) / r.height;
        setDrop({ id, where: container && y > 0.28 && y < 0.72 ? "inside" : y < 0.5 ? "before" : "after" });
      }}
      onDragLeave={() => setDrop(null)}
      onDrop={(e) => {
        e.preventDefault();
        const ids = JSON.parse(e.dataTransfer.getData(LAYER_MIME) || "[]") as string[];
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const y = (e.clientY - r.top) / r.height;
        setDrop(null);
        onDrop({ id, where: container && y > 0.28 && y < 0.72 ? "inside" : y < 0.5 ? "before" : "after" }, ids);
      }}
      onDragEnd={() => setDrop(null)}
      onPointerEnter={() => ctl.store.set({ hover: id })}
      onClick={(e) => {
        const sel = ctl.state.selection;
        if (e.shiftKey || e.metaKey) ctl.select(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
        else ctl.select([id]);
        ctl.reveal(id);
      }}
      onDoubleClick={() => !readOnly && ctl.store.set({ renaming: id })}
    >
      <button
        type="button"
        className="de-twisty"
        style={{ visibility: hasKids ? "visible" : "hidden" }}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        tabIndex={-1}
        aria-label={open ? "Fold" : "Unfold"}
      >
        <Icon name={open ? "down" : "right"} size={12} />
      </button>
      <span className="de-layer-icon" data-kind={layerKind(node)}>
        <Icon name={layerIcon(node as { type: string; layout?: { mode: string } })} size={14} />
      </span>
      {renaming ? (
        <RenameInput
          value={node.name}
          onDone={(name) => {
            ctl.store.set({ renaming: null });
            if (name !== null && name.trim() && name.trim() !== node.name) ctl.commit([{ op: "update", id, set: { name: name.trim() } }]);
          }}
        />
      ) : (
        <span className="de-row-name">
          {node.name}
          {path && <span className="de-row-path"> {path}</span>}
        </span>
      )}
      {!readOnly && (
        <span className="de-row-acts">
          <IconButton
            icon={node.locked ? "lock" : "unlock"}
            title={node.locked ? "Unlock" : "Lock"}
            size={14}
            className={node.locked ? "is-on" : undefined}
            onClick={(e) => {
              e.stopPropagation();
              ctl.toggle("locked", [id]);
            }}
          />
          <IconButton
            icon={node.visible ? "eye" : "eyeOff"}
            title={node.visible ? "Hide" : "Show"}
            size={14}
            className={!node.visible ? "is-on" : undefined}
            onClick={(e) => {
              e.stopPropagation();
              ctl.toggle("visible", [id]);
            }}
          />
        </span>
      )}
    </div>
  );
});

/** Where a layer sits, for filtered rows: its parents' names. */
function pathOf(doc: DesignDoc, id: string): string {
  const names: string[] = [];
  for (let at = doc.nodes[id]?.parent; at && doc.nodes[at]; at = doc.nodes[at].parent) names.unshift(doc.nodes[at].name);
  return names.length ? `in ${names.slice(-2).join(" / ")}` : "";
}
