// The canvas: the page's layers drawn as DOM inside a world layer moved by one CSS transform, the
// overlay above it, and every pointer, wheel and drop on it.

import { Fragment, useEffect, useMemo, useRef } from "react";
import { canvasColor, gridSpacing, wheelZoomFactor, zoomAt } from "./camera";
import { Gestures } from "./gestures";
import { pick } from "./hit";
import { FrameShadow, NodeView } from "./NodeView";
import { Overlay } from "./Overlay";
import { handleCursor, hitHandle, selectionGeometry } from "./selection";
import { selects, useCtl, useEditor } from "./store";

export const REF_MIME = "application/x-polly-design-ref";

export function Canvas() {
  const ctl = useCtl();
  const page = useEditor((s) => s.doc.pages.find((p) => p.id === s.pageId) ?? s.doc.pages[0]);
  const cam = useEditor((s) => s.camera);
  const moving = useEditor((s) => s.moving);
  const tool = useEditor((s) => s.tool);
  const space = useEditor((s) => s.spaceHeld);
  const status = useEditor((s) => s.status);
  const grid = gridSpacing(cam.zoom);
  const box = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const gestures = useMemo(() => new Gestures(ctl), [ctl]);
  const fitted = useRef(false);

  useEffect(() => {
    ctl.canvas = box.current;
    ctl.world = world.current;
    return () => {
      ctl.canvas = null;
      ctl.world = null;
    };
  }, [ctl]);

  // Fit the page once the file is drawn.
  useEffect(() => {
    if (status !== "ready" || fitted.current) return;
    fitted.current = true;
    requestAnimationFrame(() => ctl.fitAll());
  }, [status, ctl]);

  // Wheel: scroll pans, Cmd or a pinch zooms. Safari's pinch arrives as gesture events.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const at = { x: e.clientX - r.left, y: e.clientY - r.top };
      const c = ctl.state.camera;
      if (e.ctrlKey || e.metaKey) ctl.setCamera(zoomAt(c, at, c.zoom * wheelZoomFactor(e.deltaY, e.deltaMode)));
      else {
        const k = e.deltaMode === 1 ? 16 : 1;
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        ctl.setCamera({ ...c, x: c.x - dx * k, y: c.y - dy * k });
      }
    };
    let pinch0 = 1;
    const gStart = (e: Event) => {
      e.preventDefault();
      pinch0 = ctl.state.camera.zoom;
    };
    const gChange = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & { scale: number; clientX: number; clientY: number };
      const r = el.getBoundingClientRect();
      ctl.setCamera(zoomAt(ctl.state.camera, { x: ge.clientX - r.left, y: ge.clientY - r.top }, pinch0 * ge.scale));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", gStart);
    el.addEventListener("gesturechange", gChange);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", gStart);
      el.removeEventListener("gesturechange", gChange);
    };
  }, [ctl]);

  const hoverFrame = useRef(0);
  const onPointerMove = (e: React.PointerEvent) => {
    if (gestures.drag) {
      gestures.move(e.nativeEvent);
      return;
    }
    const native = e.nativeEvent;
    cancelAnimationFrame(hoverFrame.current);
    hoverFrame.current = requestAnimationFrame(() => {
      if (gestures.drag || !box.current) return;
      const s = ctl.state;
      let cursor = "";
      if (selects(s.tool) && !s.spaceHeld) {
        const geo = selectionGeometry(ctl);
        const r = box.current.getBoundingClientRect();
        const hit = geo ? hitHandle(geo, s.camera, { x: native.clientX - r.left, y: native.clientY - r.top }) : null;
        if (hit?.kind === "resize") cursor = handleCursor(hit.handle, geo?.single ? (ctl.doc.nodes[geo.single]?.rotation ?? 0) : 0);
        else if (hit?.kind === "rotate") cursor = "alias";
        else if (hit?.kind === "end") cursor = "crosshair";
      }
      box.current.style.cursor = cursor;
      const hover = cursor ? null : gestures.hover(native);
      if (hover !== s.hover) ctl.store.set({ hover });
    });
  };

  const cursorClass = space || tool === "hand" ? "is-hand" : selects(tool) ? "" : tool === "comment" ? "is-comment" : "is-draw";

  return (
    <div
      ref={box}
      className={`de-canvas ${cursorClass}`}
      style={{
        backgroundColor: canvasColor(page?.background) ?? "var(--de-canvas)",
        backgroundSize: `${grid}px ${grid}px`,
        backgroundPosition: `${cam.x}px ${cam.y}px`,
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest(".de-pop, .de-pin, .de-frame-label")) return;
        (e.currentTarget as HTMLElement).focus?.();
        if (gestures.down(e.nativeEvent)) {
          e.preventDefault();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          ctl.store.set({ hover: null });
        }
      }}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => gestures.up(e.nativeEvent)}
      onPointerCancel={() => gestures.cancel()}
      onLostPointerCapture={() => gestures.drag && gestures.cancel()}
      onPointerLeave={() => !gestures.drag && ctl.store.set({ hover: null })}
      onContextMenu={(e) => {
        e.preventDefault();
        if ((e.target as HTMLElement).closest(".de-pop, .de-pin")) return;
        const s = ctl.state;
        if (s.editingText) return;
        if (selects(s.tool)) {
          const hit = pick(ctl.doc, ctl.hitsAt(e.clientX, e.clientY), { selection: s.selection, entered: null, deep: e.metaKey });
          if (hit && !s.selection.includes(hit)) ctl.select([hit]);
        }
        ctl.store.set({ contextMenu: { x: e.clientX, y: e.clientY, at: ctl.toPage(e.clientX, e.clientY), parent: ctl.dropParent(e.clientX, e.clientY) } });
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest(".de-pop, .de-pin, .de-frame-label, [data-editing]")) return;
        gestures.doubleClick(e);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes(REF_MIME)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        const at = ctl.toPage(e.clientX, e.clientY);
        const parent = ctl.dropParent(e.clientX, e.clientY);
        const ref = e.dataTransfer.getData(REF_MIME);
        if (ref) return ctl.dropReference(ref, at, parent);
        const files = [...e.dataTransfer.files];
        if (files.length) void ctl.importFiles(files, at, parent);
      }}
    >
      <div
        ref={world}
        className="de-world"
        style={{
          transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})`,
          willChange: moving ? "transform" : "auto",
        }}
      >
        {page?.children.map((id) => (
          <Fragment key={id}>
            <FrameShadow id={id} />
            <NodeView id={id} />
          </Fragment>
        ))}
      </div>
      <Overlay
        onLabelDown={(e, id) => {
          if (e.button !== 0 || !selects(ctl.state.tool)) return;
          e.stopPropagation();
          const sel = ctl.state.selection;
          if (e.shiftKey) ctl.select(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
          else if (!sel.includes(id)) ctl.select([id]);
          if (ctl.state.readOnly || !ctl.state.selection.includes(id)) return;
          // Drag a frame by its name.
          const native = e.nativeEvent;
          gestures.startMove(
            ctl.state.selection,
            ctl.toPage(native.clientX, native.clientY),
            { x: native.clientX, y: native.clientY },
            native.altKey,
            null,
          );
          box.current?.setPointerCapture(e.pointerId);
        }}
      />
    </div>
  );
}
