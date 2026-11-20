// One layer drawn as one element: styles from the shared `nodeCss`, children as their own
// `NodeView`s. Each view reads only its own node and its parent from the store, so an edit
// re-renders the layers it changed and nothing else. Text is written in place with
// contentEditable while it is being edited (IME safe: the page owns the text until the end).

import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { lineSvg, nodeCss, reactStyle, vectorSvg } from "../../shared/design/style";
import type { DesignNode } from "../../shared/design/types";
import { useCtl, useEditor } from "./store";

export const NodeView = memo(function NodeView({ id }: { id: string }) {
  const ctl = useCtl();
  const node = useEditor((s) => s.doc.nodes[id]) as DesignNode | undefined;
  const parent = useEditor((s) => {
    const p = s.doc.nodes[id]?.parent;
    return p ? s.doc.nodes[p] : undefined;
  });
  const editing = useEditor((s) => s.editingText === id);
  // An agent's new layer appearing in turn (purely visual: it is in the file already).
  const revealAt = useEditor((s) => s.reveal?.[id]);
  const usesAssets = !!node && (node.type === "image" || ("fills" in node && node.fills.some((f) => f.type === "image")));
  const assets = useEditor((s) => (usesAssets ? s.assetsVersion : 0));
  const el = useRef<HTMLDivElement | null>(null);

  const style = useMemo(() => {
    if (!node) return {};
    const css = reactStyle(nodeCss(node, parent, ctl.assetUrl));
    if (editing) {
      // Room to type: an empty text still shows a caret.
      Object.assign(css, { minWidth: "1px", minHeight: "1em", outline: "none", cursor: "text", userSelect: "text", WebkitUserSelect: "text" });
    }
    return css;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node, parent, editing, assets, ctl]);

  // Editing starts: hand the words to the page, select them all, focus.
  useLayoutEffect(() => {
    const e = el.current;
    if (!editing || !e || node?.type !== "text") return;
    e.textContent = node.text;
    e.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(e);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    // Only on entering edit mode; later remote changes to the words do not overwrite typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  if (!node) return null;
  const shown = revealAt === undefined ? style : { ...style, animation: `de-reveal 420ms cubic-bezier(0.2, 0.7, 0.2, 1) ${revealAt}ms backwards` };
  const ref = (e: HTMLDivElement | null) => {
    el.current = e;
    ctl.register(id, e);
  };

  if (node.type === "frame" || node.type === "group") {
    return (
      <div ref={ref} data-id={id} style={shown}>
        {node.children.map((c) => (
          <NodeView key={c} id={c} />
        ))}
      </div>
    );
  }
  if (node.type === "text") {
    if (editing) {
      return (
        <div
          ref={ref}
          data-id={id}
          data-editing=""
          style={style}
          contentEditable="plaintext-only"
          suppressContentEditableWarning
          spellCheck={false}
          onBlur={(e) => {
            if (ctl.state.editingText === id) ctl.endTextEdit((e.currentTarget as HTMLElement).innerText);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      );
    }
    return (
      <div ref={ref} data-id={id} style={shown}>
        {node.text}
      </div>
    );
  }
  if (node.type === "line") return <div ref={ref} data-id={id} style={shown} dangerouslySetInnerHTML={{ __html: lineSvg(node) }} />;
  if (node.type === "vector") return <div ref={ref} data-id={id} style={shown} dangerouslySetInnerHTML={{ __html: vectorSvg(node) }} />;
  return <div ref={ref} data-id={id} style={shown} />;
});

/**
 * The soft shadow a screen casts on the canvas (not part of the design): an element under the
 * frame with its box, turn and corners.
 */
export const FrameShadow = memo(function FrameShadow({ id }: { id: string }) {
  const node = useEditor((s) => s.doc.nodes[id]) as DesignNode | undefined;
  const revealAt = useEditor((s) => s.reveal?.[id]);
  const style = useMemo(() => {
    if (!node || node.type !== "frame" || !node.visible) return null;
    const css = reactStyle(nodeCss(node, undefined, () => ""));
    const keep: Record<string, string> = {};
    for (const k of ["position", "left", "top", "width", "height", "transform", "borderRadius", "boxSizing"]) if (css[k]) keep[k] = css[k];
    return keep;
  }, [node]);
  if (!style) return null;
  return <div className="de-frame-shadow" aria-hidden style={revealAt === undefined ? style : { ...style, animation: `de-reveal 420ms ease-out ${revealAt}ms backwards` }} />;
});
