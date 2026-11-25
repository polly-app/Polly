// The top bar (back, file name, versions, who is in the file, comments, share, export, send to
// the designer), the read-only strip, the bottom toolbar (tools, device presets, undo, zoom),
// and the Send to designer dialog.

import { useRef, useState } from "react";
import { DEVICES } from "../../../shared/design/presets";
import type { Item } from "../../departments/types";
import { agentColor } from "../controller";
import type { ExportFormat } from "../designApi";
import { type Tool, useCtl, useEditor } from "../store";
import { Face } from "./Comments";
import { IconButton, useDismiss } from "./fields";
import { FigmaLogo, Icon } from "./icons";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const CMD = isMac ? "⌘" : "Ctrl+";

export function TopBar({
  item,
  versions,
  makerName,
  onClose,
  onOpenVersion,
  onApprove,
  canApprove,
  onImport,
}: {
  item: Item;
  versions: Item[];
  makerName: string;
  onClose(): void;
  onOpenVersion(id: string): void;
  onApprove(): void;
  canApprove: boolean;
  /** Opens the file picker for pictures, SVG and design files. */
  onImport(): void;
}) {
  const ctl = useCtl();
  const name = useEditor((s) => s.doc.name);
  const readOnly = useEditor((s) => s.readOnly);
  const presence = useEditor((s) => s.presence);
  const comments = useEditor((s) => s.comments);
  const commentsOpen = useEditor((s) => s.commentsOpen);
  const selection = useEditor((s) => s.selection);
  const connected = useEditor((s) => s.connected);
  const status = useEditor((s) => s.status);
  const [renaming, setRenaming] = useState(false);
  const [exporting, setExporting] = useState(false);
  const openCount = comments.filter((c) => c.state === "open").length;
  const agents = Object.values(presence).sort((a, b) => b.at - a.at);
  const line = agents.find((a) => a.text);
  const share = async () => {
    const top = selection.length === 1 && ctl.doc.nodes[selection[0]] && !ctl.doc.nodes[ctl.doc.nodes[selection[0]].parent] ? selection[0] : null;
    const ref = top ? `design:${item.id}/${top}` : `design:${item.id}`;
    try {
      await navigator.clipboard.writeText(ref);
      ctl.notice(`Copied ${ref}. Paste it into any agent's chat.`);
    } catch {
      ctl.notice(`The reference is ${ref}.`);
    }
  };
  return (
    <header className="de-topbar">
      <div className="de-top-left">
        <button type="button" className="de-back" onClick={onClose} title="Back">
          <Icon name="back" />
        </button>
        <PanelToggle side="left" />
        <div className="de-title">
          {renaming && !readOnly ? (
            <input
              className="de-rename is-title"
              autoFocus
              defaultValue={name}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => {
                setRenaming(false);
                const v = e.target.value.trim();
                if (v && v !== name) ctl.commit([{ op: "doc.update", set: { name: v } }]);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setRenaming(false);
              }}
            />
          ) : (
            <button type="button" className="de-name" onClick={() => !readOnly && setRenaming(true)} title={readOnly ? name : `${name} · click to rename`}>
              {status === "ready" ? name : "Opening…"}
            </button>
          )}
          <VersionPicker item={item} versions={versions} onOpen={onOpenVersion} />
          <span className="de-state" data-tone={STATE_WORD[item.state]?.[1] ?? "quiet"} title="Where this version is">
            {STATE_WORD[item.state]?.[0] ?? item.state}
          </span>
        </div>
      </div>
      <div className="de-top-mid">
        {line && (
          <div className="de-status-line" style={{ ["--agent" as string]: agentColor(line.by.id) }}>
            <Face by={line.by} size={20} />
            <span>{line.text}</span>
          </div>
        )}
        {!connected && status === "ready" && <span className="de-warn-text">Live updates paused. Reconnecting…</span>}
      </div>
      <div className="de-top-right">
        {agents.length > 0 && (
          <div className="de-faces" title={agents.map((a) => a.by.name).join(", ") + " in this file"}>
            {agents.slice(0, 4).map((a) => (
              <Face key={a.by.id} by={a.by} size={26} />
            ))}
          </div>
        )}
        <button type="button" className="de-btn is-icon" aria-pressed={commentsOpen} onClick={() => ctl.store.set({ commentsOpen: !commentsOpen })} title={`Comments${openCount ? ` (${openCount} open)` : ""} · C to pin one`}>
          <Icon name="comment" />
          {openCount > 0 && <span className="de-count">{openCount}</span>}
        </button>
        <IconButton icon="link" title="Copy the design reference (design:…) for an agent's chat" onClick={() => void share()} className="de-top-icon" />
        {!readOnly && <ImportMenu onFiles={onImport} />}
        <div className="de-menu-wrap">
          <button type="button" className="de-btn" aria-expanded={exporting} onClick={() => setExporting(!exporting)} title="Export PNG, SVG, PDF, HTML or the design file">
            <Icon name="download" /> <span className="de-btn-label">Export</span>
          </button>
          {exporting && <ExportMenu onClose={() => setExporting(false)} />}
        </div>
        {canApprove && (
          <button type="button" className="de-btn is-approve" onClick={onApprove} title="Approve this version">
            <Icon name="check" /> <span className="de-btn-label">Approve</span>
          </button>
        )}
        <PanelToggle side="right" />
        <button type="button" className="de-btn is-dark" disabled={readOnly} onClick={() => ctl.store.set({ sending: true })} title={`Send to ${makerName} with your note and the open comments`}>
          <Icon name="send" /> Send to {makerName}
        </button>
      </div>
    </header>
  );
}

/** The design's state, as a word. */
const STATE_WORD: Record<string, [string, "accent" | "info" | "warn" | "good" | "quiet" | "bad"]> = {
  making: ["Being made", "info"],
  review: ["Waiting for you", "accent"],
  approved: ["Approved", "good"],
  commented: ["Sent back", "warn"],
  redo: ["Being redone", "info"],
  failed: ["Failed", "bad"],
};

function PanelToggle({ side }: { side: "left" | "right" }) {
  const ctl = useCtl();
  const open = useEditor((s) => (side === "left" ? s.leftOpen : s.rightOpen));
  return (
    <IconButton
      icon={side === "left" ? "panelLeft" : "panelRight"}
      title={`${open ? "Hide" : "Show"} the ${side === "left" ? "layers" : "inspector"} panel (${CMD}${side === "left" ? "\\" : "."})`}
      active={!open}
      className="de-top-icon is-quiet"
      onClick={() => ctl.store.set(side === "left" ? { leftOpen: !open } : { rightOpen: !open })}
    />
  );
}

function VersionPicker({ item, versions, onOpen }: { item: Item; versions: Item[]; onOpen(id: string): void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, () => setOpen(false), open);
  const newest = versions[0]?.id === item.id;
  return (
    <div className="de-menu-wrap" ref={ref}>
      <button type="button" className="de-version" onClick={() => setOpen(!open)} disabled={versions.length < 2}>
        Version {item.version}
        {!newest && <span className="de-badge">Older</span>}
        {versions.length > 1 && <Icon name="down" size={12} />}
      </button>
      {open && (
        <div className="de-pop de-menu is-left">
          {versions.map((v, i) => (
            <button
              key={v.id}
              type="button"
              className="de-menu-item"
              aria-selected={v.id === item.id}
              onClick={() => {
                setOpen(false);
                if (v.id !== item.id) onOpen(v.id);
              }}
            >
              <Icon name="version" className="de-menu-ico" />
              <span className="de-menu-text">Version {v.version}</span>
              <span className="de-quiet">{i === 0 ? "Newest" : new Date(v.createdAt * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
              {v.id === item.id && <Icon name="check" size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ImportMenu({ onFiles }: { onFiles(): void }) {
  const ctl = useCtl();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, () => setOpen(false), open);
  return (
    <div className="de-menu-wrap" ref={ref}>
      <button type="button" className="de-btn" aria-expanded={open} onClick={() => setOpen(!open)} title={`Import pictures, SVG, a design file, or from Figma (Shift ${CMD}K for pictures)`}>
        <Icon name="upload" /> <span className="de-btn-label">Import</span>
      </button>
      {open && (
        <div className="de-pop de-menu">
          <button
            type="button"
            className="de-menu-item"
            onClick={() => {
              setOpen(false);
              onFiles();
            }}
          >
            <Icon name="files" className="de-menu-ico" />
            <span className="de-menu-text">Pictures, SVG or a design file…</span>
            <kbd className="de-kbd">⇧{CMD}K</kbd>
          </button>
          <button
            type="button"
            className="de-menu-item"
            onClick={() => {
              setOpen(false);
              ctl.store.set({ figmaOpen: true });
            }}
          >
            <FigmaLogo className="de-menu-ico" />
            <span className="de-menu-text">From Figma…</span>
          </button>
        </div>
      )}
    </div>
  );
}

function ExportMenu({ onClose }: { onClose(): void }) {
  const ctl = useCtl();
  const ref = useRef<HTMLDivElement>(null);
  const selection = useEditor((s) => s.selection);
  useDismiss(ref, onClose);
  const what = selection.length ? (selection.length === 1 ? ctl.doc.nodes[selection[0]]?.name : `${selection.length} layers`) : "The first frame";
  const go = (format: ExportFormat, scale?: 1 | 2 | 3) => {
    onClose();
    void ctl.exportAs(format, scale);
  };
  return (
    <div ref={ref} className="de-pop de-menu">
      <div className="de-menu-label">{what}</div>
      <button type="button" className="de-menu-item" onClick={() => go("png", 1)}>
        <Icon name="image" className="de-menu-ico" />
        <span className="de-menu-text">PNG</span>
        <span className="de-quiet">1x</span>
      </button>
      <button type="button" className="de-menu-item" onClick={() => go("png", 2)}>
        <Icon name="image" className="de-menu-ico" />
        <span className="de-menu-text">PNG</span>
        <span className="de-quiet">2x</span>
      </button>
      <button type="button" className="de-menu-item" onClick={() => go("png", 3)}>
        <Icon name="image" className="de-menu-ico" />
        <span className="de-menu-text">PNG</span>
        <span className="de-quiet">3x</span>
      </button>
      <button type="button" className="de-menu-item" onClick={() => go("pdf")}>
        <Icon name="pdf" className="de-menu-ico" />
        <span className="de-menu-text">PDF</span>
      </button>
      <button type="button" className="de-menu-item" onClick={() => go("html")}>
        <Icon name="code" className="de-menu-ico" />
        <span className="de-menu-text">HTML with CSS</span>
      </button>
      <div className="de-menu-sep" />
      <button
        type="button"
        className="de-menu-item"
        title="Puts SVG on the clipboard; Cmd+V in Figma makes editable layers"
        onClick={() => {
          onClose();
          void ctl.copySvg();
        }}
      >
        <FigmaLogo className="de-menu-ico" />
        <span className="de-menu-text">Copy for Figma</span>
        <span className="de-quiet">SVG</span>
      </button>
      <button
        type="button"
        className="de-menu-item"
        onClick={() => {
          onClose();
          void ctl.downloadSvg();
        }}
      >
        <Icon name="vector" className="de-menu-ico" />
        <span className="de-menu-text">Download SVG</span>
      </button>
      <div className="de-menu-sep" />
      <div className="de-menu-label">The whole file</div>
      <button type="button" className="de-menu-item" onClick={() => go("json")}>
        <Icon name="braces" className="de-menu-ico" />
        <span className="de-menu-text">Design file</span>
        <span className="de-quiet">JSON</span>
      </button>
    </div>
  );
}

/** Older versions and approved files: what can be done from here. */
export function ReadOnlyStrip({ item, versions, onRestore }: { item: Item; versions: Item[]; onRestore(): void }) {
  const newest = versions[0]?.id === item.id;
  return (
    <div className="de-strip">
      <Icon name="lock" size={14} />
      <span>{newest ? "This design is approved, so it is read only." : `Version ${item.version} of ${versions[0]?.version ?? item.version} is read only.`}</span>
      <button type="button" className="de-btn is-small" onClick={onRestore}>
        <Icon name={newest ? "edit" : "restore"} size={14} />
        {newest ? "Edit as a new version" : "Restore as new version"}
      </button>
    </div>
  );
}

const TOOLS: { tool: Tool; icon: string; label: string; key: string }[] = [
  { tool: "move", icon: "move", label: "Move", key: "V" },
  { tool: "scale", icon: "scale", label: "Scale (resizing scales type, strokes and spacing too)", key: "K" },
  { tool: "hand", icon: "hand", label: "Hand", key: "H" },
  { tool: "frame", icon: "frame", label: "Frame", key: "F" },
  { tool: "rect", icon: "rect", label: "Rectangle", key: "R" },
  { tool: "ellipse", icon: "ellipse", label: "Ellipse", key: "O" },
  { tool: "line", icon: "line", label: "Line", key: "L" },
  { tool: "text", icon: "text", label: "Text", key: "T" },
];

export function Toolbar({ onImage }: { onImage(): void }) {
  const ctl = useCtl();
  const tool = useEditor((s) => s.tool);
  const zoom = useEditor((s) => s.camera.zoom);
  const preset = useEditor((s) => s.framePreset);
  const readOnly = useEditor((s) => s.readOnly);
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);
  const [menu, setMenu] = useState<"frames" | "zoom" | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, () => setMenu(null), !!menu);
  return (
    <div className="de-toolbar" ref={ref}>
      {TOOLS.map((t) => (
        <div key={t.tool} className="de-tool-wrap">
          <button
            type="button"
            className="de-tool"
            aria-pressed={tool === t.tool}
            disabled={readOnly && t.tool !== "move" && t.tool !== "hand" && t.tool !== "scale"}
            title={`${t.label} (${t.key})`}
            onClick={() => ctl.setTool(t.tool)}
          >
            <Icon name={t.icon} size={18} />
          </button>
          {t.tool === "frame" && !readOnly && (
            <button type="button" className="de-tool-more" title="Frame sizes" onClick={() => setMenu(menu === "frames" ? null : "frames")}>
              <Icon name="down" size={10} />
            </button>
          )}
        </div>
      ))}
      <button type="button" className="de-tool" disabled={readOnly} title={`Picture (Shift ${CMD}K)`} onClick={onImage}>
        <Icon name="image" size={18} />
      </button>
      <button type="button" className="de-tool" aria-pressed={tool === "comment"} title="Comment (C)" onClick={() => ctl.setTool("comment")}>
        <Icon name="comment" size={18} />
      </button>
      <span className="de-tool-sep" />
      <button type="button" className="de-tool" disabled={!canUndo || readOnly} title={`Undo (${CMD}Z)`} onClick={ctl.undo}>
        <Icon name="undo" size={18} />
      </button>
      <button type="button" className="de-tool" disabled={!canRedo || readOnly} title={`Redo (Shift ${CMD}Z)`} onClick={ctl.redo}>
        <Icon name="redo" size={18} />
      </button>
      <span className="de-tool-sep" />
      <button type="button" className="de-zoom" title="Zoom" onClick={() => setMenu(menu === "zoom" ? null : "zoom")}>
        {Math.round(zoom * 100)}%
        <Icon name="down" size={10} />
      </button>
      {menu === "frames" && (
        <div className="de-pop de-menu is-up is-frames">
          <div className="de-menu-label">Frame size for a click</div>
          {(["Phone", "Tablet", "Desktop"] as const).map((g) => (
            <div key={g}>
              <div className="de-menu-group">{g}</div>
              {DEVICES.filter((d) => d.group === g).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className="de-menu-item"
                  aria-selected={d.id === preset}
                  onClick={() => {
                    ctl.store.set({ framePreset: d.id });
                    ctl.setTool("frame");
                    setMenu(null);
                  }}
                >
                  <Icon name={g === "Phone" ? "phone" : g === "Tablet" ? "tablet" : "desktop"} className="de-menu-ico" />
                  <span className="de-menu-text">{d.name}</span>
                  <span className="de-quiet">
                    {d.w} × {d.h}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      {menu === "zoom" && (
        <div className="de-pop de-menu is-up is-zoom">
          {[
            ["Zoom in", `${CMD}+`, () => ctl.zoomStep(1), "zoomIn"],
            ["Zoom out", `${CMD}-`, () => ctl.zoomStep(-1), "zoomOut"],
            ["Zoom to 100%", "⇧0", () => ctl.zoomTo(1), "actualSize"],
            ["Zoom to fit", "⇧1", () => ctl.fitAll(), "fit"],
            ["Zoom to selection", "⇧2", () => ctl.fitSelection(), "fitSelection"],
          ].map(([label, key, fn, icon]) => (
            <button
              key={label as string}
              type="button"
              className="de-menu-item"
              onClick={() => {
                (fn as () => void)();
                setMenu(null);
              }}
            >
              <Icon name={icon as string} className="de-menu-ico" />
              <span className="de-menu-text">{label as string}</span>
              <kbd className="de-kbd">{key as string}</kbd>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function SendDialog({ makerName, onSend }: { makerName: string; onSend(text: string): Promise<void> }) {
  const ctl = useCtl();
  const comments = useEditor((s) => s.comments);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const open = comments.filter((c) => c.state === "open").length;
  const ref = useRef<HTMLDivElement>(null);
  const close = () => ctl.store.set({ sending: false });
  useDismiss(ref, close);
  const send = async () => {
    if (busy || (!text.trim() && !open)) return;
    setBusy(true);
    try {
      ctl.endTextIfAny();
      await onSend(text.trim());
      ctl.store.set({ sending: false });
      ctl.notice(`Sent to ${makerName}. The next version shows up here when it is ready.`);
    } catch (e) {
      ctl.notice(e instanceof Error ? e.message : "It could not be sent.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="de-modal-back">
      <div ref={ref} className="de-pop de-modal" role="dialog" aria-label={`Send to ${makerName}`}>
        <h3>Send to {makerName}</h3>
        <p className="de-quiet">{makerName} makes the next version from your note{open ? " and the open comments" : ""}. This version stays in the history.</p>
        <textarea
          className="de-input de-textarea"
          autoFocus
          rows={5}
          placeholder="What should change? For example: tighter spacing on the cards, a warmer accent, and a bigger Pay button."
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.metaKey) void send();
          }}
        />
        <div className="de-modal-foot">
          <span className="de-quiet">
            {open ? (
              <>
                <Icon name="comment" size={14} /> {open} open {open === 1 ? "comment goes" : "comments go"} with it
              </>
            ) : (
              "No open comments"
            )}
          </span>
          <span className="de-spacer" />
          <button type="button" className="de-btn" onClick={close}>
            Cancel
          </button>
          <button type="button" className="de-btn is-dark" disabled={busy || (!text.trim() && !open)} onClick={() => void send()}>
            <Icon name="send" size={14} />
            {busy ? "Sending…" : "Send"}
          </button>
        </div>
      </div>
    </div>
  );
}
