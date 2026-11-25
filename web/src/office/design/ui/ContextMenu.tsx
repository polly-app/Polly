// The right-click menu (on layers, the canvas, and layer rows): every common command for the
// selection with its shortcut, disabled ones greyed, kept inside the window.

import { useLayoutEffect, useRef, useState } from "react";
import { isContainer } from "../hit";
import { useCtl, useEditor } from "../store";
import { CMD } from "./Bars";
import { useDismiss } from "./fields";
import { FigmaLogo, Icon } from "./icons";

/** icon: a name from the icon set, or "figma" for the Figma mark. */
type Item = { label: string; icon: string; keys?: string; run(): void; enabled: boolean } | "sep";

export function ContextMenu() {
  const ctl = useCtl();
  const menu = useEditor((s) => s.contextMenu);
  const selection = useEditor((s) => s.selection);
  const readOnly = useEditor((s) => s.readOnly);
  const doc = useEditor((s) => s.doc);
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const close = () => ctl.store.set({ contextMenu: null });
  useDismiss(ref, close, !!menu);

  // Keep it inside the window: open up or to the left when there is no room.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPlace(null);
    // Placed in the editor's own box (it may sit inside a moved container), kept inside it.
    const host = (ref.current.offsetParent as HTMLElement | null)?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    const w = ref.current.offsetWidth;
    const h = ref.current.offsetHeight;
    const x = menu.x - host.left;
    const y = menu.y - host.top;
    const left = x + w + 8 > host.width ? Math.max(8, x - w) : x;
    const top = y + h + 8 > host.height ? Math.max(8, Math.min(y - h, host.height - h - 8)) : y;
    setPlace({ left, top });
  }, [menu]);

  if (!menu) return null;
  const has = selection.length > 0;
  const edit = !readOnly;
  const first = doc.nodes[selection[0]];
  const hidden = !!first && !first.visible;
  const locked = !!first && first.locked;
  const container = selection.some((id) => isContainer(doc, id));
  const items: Item[] = [
    { label: "Copy", icon: "copy", keys: `${CMD}C`, enabled: has, run: () => {
      const text = ctl.copyText();
      if (text) void navigator.clipboard?.writeText(text).catch(() => undefined);
    } },
    { label: "Paste", icon: "paste", keys: `${CMD}V`, enabled: edit && !!ctl.clip, run: () => void ctl.paste(null) },
    { label: "Paste here", icon: "pasteHere", enabled: edit && !!ctl.clip && !!menu.at, run: () => menu.at && ctl.pasteHere(menu.at, menu.parent ?? ctl.state.pageId) },
    { label: "Duplicate", icon: "duplicate", keys: `${CMD}D`, enabled: edit && has, run: () => ctl.duplicate() },
    { label: "Delete", icon: "trash", keys: "⌫", enabled: edit && has, run: () => ctl.deleteSelection() },
    "sep",
    { label: "Group", icon: "group", keys: `${CMD}G`, enabled: edit && has, run: () => ctl.group() },
    { label: "Ungroup", icon: "ungroup", keys: `⇧${CMD}G`, enabled: edit && container, run: () => ctl.ungroup() },
    { label: "Frame selection", icon: "frameSelection", keys: `⌥${CMD}G`, enabled: edit && has, run: () => ctl.frameSelection() },
    { label: first?.type === "frame" && first.layout.mode !== "none" && selection.length === 1 ? "Remove auto layout" : "Add auto layout", icon: "auto", keys: "⇧A", enabled: edit && has, run: () => ctl.autoLayout() },
    "sep",
    { label: "Bring to front", icon: "toFront", keys: `⌥${CMD}]`, enabled: edit && has, run: () => ctl.arrange("front") },
    { label: "Bring forward", icon: "forward", keys: `${CMD}]`, enabled: edit && has, run: () => ctl.arrange("forward") },
    { label: "Send backward", icon: "backward", keys: `${CMD}[`, enabled: edit && has, run: () => ctl.arrange("backward") },
    { label: "Send to back", icon: "toBack", keys: `⌥${CMD}[`, enabled: edit && has, run: () => ctl.arrange("back") },
    "sep",
    { label: "Flip horizontal", icon: "flipH", keys: "⇧H", enabled: edit && has, run: () => ctl.flip("h") },
    { label: "Flip vertical", icon: "flipV", keys: "⇧V", enabled: edit && has, run: () => ctl.flip("v") },
    "sep",
    { label: hidden ? "Show" : "Hide", icon: hidden ? "eye" : "eyeOff", keys: `⇧${CMD}H`, enabled: edit && has, run: () => ctl.toggle("visible") },
    { label: locked ? "Unlock" : "Lock", icon: locked ? "unlock" : "lock", keys: `⇧${CMD}L`, enabled: edit && has, run: () => ctl.toggle("locked") },
    "sep",
    { label: "Copy for Figma", icon: "figma", enabled: true, run: () => void ctl.copySvg() },
    { label: "Copy as SVG", icon: "vector", enabled: true, run: () => void ctl.copySvg() },
    { label: "Copy reference", icon: "link", enabled: true, run: () => void ctl.copyReference() },
    "sep",
    { label: "Comment here", icon: "comment", keys: "C", enabled: !!menu.at, run: () => menu.at && ctl.commentAt(menu.at) },
  ];
  return (
    <div
      ref={ref}
      className="de-pop de-menu de-context"
      role="menu"
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it, i) =>
        it === "sep" ? (
          <div key={i} className="de-menu-sep" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            className="de-menu-item"
            disabled={!it.enabled}
            onClick={() => {
              close();
              it.run();
            }}
          >
            {it.icon === "figma" ? <FigmaLogo size={14} className="de-menu-ico" /> : <Icon name={it.icon} size={14} className="de-menu-ico" />}
            <span className="de-menu-text">{it.label}</span>
            {it.keys && <kbd className="de-kbd">{it.keys}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}
