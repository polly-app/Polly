// The design editor: a design file on a 2D canvas, edited by the user and by agents at once.
// Mounted full screen over the office. Every key is handled on the editor's root and stopped
// there, so none reaches the world.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Item } from "../departments/types";
import type { Author } from "../../shared/design/types";
import { Canvas } from "./Canvas";
import { Controller } from "./controller";
import type { DesignApi } from "./designApi";
import { EditorContext, useEditor } from "./store";
import { ReadOnlyStrip, SendDialog, Toolbar, TopBar } from "./ui/Bars";
import { CommentsPanel } from "./ui/Comments";
import { ContextMenu } from "./ui/ContextMenu";
import { FigmaDialog } from "./ui/FigmaDialog";
import { Inspector } from "./ui/Inspector";
import { Layers, Pages } from "./ui/Layers";
import { Icon } from "./ui/icons";
import { References, type DesignChoice } from "./ui/References";
import "./design.css";

/** The class on the editor's root element (key guards let events from inside it through). */
export const DESIGN_EDITOR_ROOT_CLASS = "de-root";

export type DesignEditorProps = {
  deptId: string;
  item: Item;
  /** Every version of this design, newest first. */
  versions: Item[];
  api: DesignApi;
  /** Who a send back goes to, e.g. "Mira". */
  makerName: string;
  actions: { sendBack(text: string): Promise<void>; approve(): Promise<void>; openVersion(itemId: string): void };
  onClose(): void;
  /** Approved designs the References tab offers (optional). */
  designs?: DesignChoice[];
  /** An agent's avatar id, for its sticker portrait on cursors, chips and comments (optional). */
  avatarOf?: (by: Author) => string | undefined;
};

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
};

export function DesignEditor(props: DesignEditorProps) {
  const { item, versions, api, deptId } = props;
  const readOnly = (versions.length > 0 && versions[0].id !== item.id) || item.state === "approved";
  const ctl = useMemo(() => new Controller(api, item.id, deptId, readOnly), [api, item.id, deptId, readOnly]);
  useEffect(() => ctl.start(), [ctl]);
  ctl.avatarOf = props.avatarOf ?? null;
  return (
    <EditorContext.Provider value={ctl}>
      <Shell {...props} ctl={ctl} readOnly={readOnly} />
    </EditorContext.Provider>
  );
}

function Shell({ ctl, item, versions, makerName, actions, onClose, designs, readOnly, api }: DesignEditorProps & { ctl: Controller; readOnly: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const trap = useRef<HTMLTextAreaElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const status = useEditor((s) => s.status);
  const failure = useEditor((s) => s.failure);
  const leftTab = useEditor((s) => s.leftTab);
  const commentsOpen = useEditor((s) => s.commentsOpen);
  const sending = useEditor((s) => s.sending);
  const figmaOpen = useEditor((s) => s.figmaOpen);
  const notice = useEditor((s) => s.notice);
  const refCount = useEditor((s) => s.doc.references.length);
  const leftOpen = useEditor((s) => s.leftOpen);
  const rightOpen = useEditor((s) => s.rightOpen);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, []);

  // Keys: handled here and stopped (in React's dispatch, after the fields inside have had them),
  // so the world never hears them.
  const keys = useRef<{ down(e: KeyboardEvent): void; up(e: KeyboardEvent): void } | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const refocus = () => requestAnimationFrame(() => root.current?.focus({ preventScroll: true }));
    let pasted = false;
    const viaTrap = (text: string | null) => {
      const t = trap.current;
      if (!t) return;
      t.value = text ?? "";
      t.focus({ preventScroll: true });
      t.select();
      setTimeout(() => {
        t.value = "";
        root.current?.focus({ preventScroll: true });
      }, 0);
    };
    const down = (e: KeyboardEvent) => {
      const s = ctl.state;
      if (e.key === "Alt" && !s.altHeld) ctl.store.set({ altHeld: true });
      const mod = e.metaKey || e.ctrlKey;
      const code = e.code;
      const key = e.key.toLowerCase();
      if (e.isComposing) return;
      if (s.editingText) {
        if (e.key === "Escape" || (e.key === "Enter" && mod)) {
          e.preventDefault();
          ctl.endTextIfAny();
          refocus();
        }
        return;
      }
      if (e.target === trap.current) return;
      if (isTyping(e.target)) return;
      if (s.sending || s.figmaOpen) return;
      const done = () => e.preventDefault();
      // An open right-click menu closes on any key (focus stays on the canvas, not in the menu);
      // Esc only closes it, other keys go on to their command.
      if (s.contextMenu && !["Shift", "Alt", "Meta", "Control"].includes(e.key)) {
        ctl.store.set({ contextMenu: null });
        if (e.key === "Escape") return done();
      }

      if (code === "Space") {
        if (!e.repeat) ctl.store.set({ spaceHeld: true });
        return done();
      }
      if (mod) {
        if (key === "z") {
          done();
          return e.shiftKey ? ctl.redo() : ctl.undo();
        }
        if (key === "y") return done(), ctl.redo();
        if (code === "Backslash") return done(), ctl.store.set({ leftOpen: !s.leftOpen });
        if (code === "Period") return done(), ctl.store.set({ rightOpen: !s.rightOpen });
        if (key === "c" || key === "x") {
          if (!s.selection.length) return;
          const text = key === "x" && !s.readOnly ? ctl.cut() : ctl.copyText();
          viaTrap(text);
          return; // the browser copies the trap's text
        }
        if (key === "v") {
          if (s.readOnly) return done(), ctl.notice("This version is read only.");
          pasted = false;
          viaTrap("");
          // No paste event (no system clipboard here): paste the editor's own last copy.
          setTimeout(() => {
            if (!pasted && ctl.clip) void ctl.paste(null);
          }, 80);
          return; // the paste lands in the trap and is read there
        }
        if (key === "d") return done(), ctl.duplicate();
        if (key === "a") return done(), ctl.selectAll();
        if (key === "r") return done(), s.selection[0] && ctl.store.set({ renaming: s.selection[0], leftTab: "layers" });
        if (key === "k" && e.shiftKey) return done(), imageInput.current?.click();
        if (code === "KeyG") {
          done();
          if (e.altKey) return ctl.frameSelection();
          return e.shiftKey ? ctl.ungroup() : ctl.group();
        }
        if (code === "BracketRight") return done(), ctl.arrange(e.altKey ? "front" : "forward");
        if (code === "BracketLeft") return done(), ctl.arrange(e.altKey ? "back" : "backward");
        if (code === "Equal" || key === "=" || key === "+") return done(), ctl.zoomStep(1);
        if (code === "Minus" || key === "-") return done(), ctl.zoomStep(-1);
        if (code === "Digit0") return done(), ctl.zoomTo(1);
        if (e.shiftKey && code === "KeyH") return done(), ctl.toggle("visible");
        if (e.shiftKey && code === "KeyL") return done(), ctl.toggle("locked");
        return;
      }
      if (e.key === "Escape") return done(), ctl.escape();
      if (e.key === "Enter") return done(), ctl.enter();
      if (e.key === "Delete" || e.key === "Backspace") return done(), !s.readOnly && ctl.deleteSelection();
      if (e.key.startsWith("Arrow")) {
        done();
        if (s.readOnly) return;
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        return ctl.nudge(dx, dy);
      }
      if (e.shiftKey) {
        if (code === "Digit0") return done(), ctl.zoomTo(1);
        if (code === "Digit1") return done(), ctl.fitAll();
        if (code === "Digit2") return done(), ctl.fitSelection();
        if (code === "KeyH") return done(), !s.readOnly && ctl.flip("h");
        if (code === "KeyV") return done(), !s.readOnly && ctl.flip("v");
        if (code === "KeyA") return done(), !s.readOnly && ctl.autoLayout();
        return;
      }
      if (e.altKey) return;
      const tools: Record<string, Parameters<Controller["setTool"]>[0]> = { KeyV: "move", KeyK: "scale", KeyH: "hand", KeyF: "frame", KeyR: "rect", KeyO: "ellipse", KeyL: "line", KeyT: "text", KeyC: "comment" };
      if (tools[code]) return done(), ctl.setTool(tools[code]);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") ctl.store.set({ spaceHeld: false });
      if (e.key === "Alt") ctl.store.set({ altHeld: false });
    };
    keys.current = { down, up };
    const paste = (e: ClipboardEvent) => {
      if (e.target !== trap.current && isTyping(e.target)) return;
      pasted = true;
      e.preventDefault();
      void ctl.paste(e.clipboardData);
      refocus();
    };
    const blur = () => ctl.store.set({ spaceHeld: false, altHeld: false });
    el.addEventListener("paste", paste);
    window.addEventListener("blur", blur);
    return () => {
      el.removeEventListener("paste", paste);
      window.removeEventListener("blur", blur);
    };
  }, [ctl]);

  const restore = async () => {
    if (restoring) return;
    setRestoring(true);
    try {
      const { itemId } = await api.restore(item.id);
      actions.openVersion(itemId);
    } catch (e) {
      ctl.notice(e instanceof Error ? e.message : "A new version could not be made.");
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      ref={root}
      className={DESIGN_EDITOR_ROOT_CLASS}
      tabIndex={-1}
      data-readonly={readOnly || undefined}
      onPointerDownCapture={(e) => {
        // Clicks on the canvas or panel chrome give keys back to the editor.
        if (!isTyping(e.target) && !(e.target as HTMLElement).closest("[data-editing]")) requestAnimationFrame(() => !isTyping(document.activeElement) && root.current?.focus({ preventScroll: true }));
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        keys.current?.down(e.nativeEvent);
      }}
      onKeyUp={(e) => {
        e.stopPropagation();
        keys.current?.up(e.nativeEvent);
      }}
      onKeyPress={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        if (!isTyping(e.target)) e.preventDefault();
      }}
    >
      <TopBar
        item={item}
        versions={versions}
        makerName={makerName}
        onClose={() => {
          ctl.endTextIfAny();
          onClose();
        }}
        onOpenVersion={actions.openVersion}
        onApprove={() => void actions.approve().catch((e: unknown) => ctl.notice(e instanceof Error ? e.message : "It could not be approved."))}
        canApprove={!readOnly && (item.state === "review" || item.state === "commented")}
        onImport={() => imageInput.current?.click()}
      />
      {readOnly && <ReadOnlyStrip item={item} versions={versions} onRestore={() => void restore()} />}
      <div className="de-body" data-left={leftOpen || undefined} data-right={rightOpen || undefined}>
        <aside className="de-panel de-left" hidden={!leftOpen}>
          <div className="de-tabs">
            <button type="button" className="de-tab" aria-selected={leftTab === "layers"} onClick={() => ctl.store.set({ leftTab: "layers" })}>
              <Icon name="layers" size={14} />
              Layers
            </button>
            <button type="button" className="de-tab" aria-selected={leftTab === "references"} onClick={() => ctl.store.set({ leftTab: "references" })}>
              <Icon name="reference" size={14} />
              References {refCount > 0 && <span className="de-count is-quiet">{refCount}</span>}
            </button>
          </div>
          {status !== "ready" ? null : leftTab === "layers" ? (
            <>
              <Pages />
              <Layers />
            </>
          ) : (
            <References designs={designs ?? []} />
          )}
        </aside>
        <main className="de-stage">
          <Canvas />
          <Toolbar onImage={() => imageInput.current?.click()} />
          {notice && (
            <div key={notice.key} className="de-notice" role="status">
              {notice.text}
            </div>
          )}
          {status === "loading" && <div className="de-stage-note">Opening the design…</div>}
          {status === "failed" && (
            <div className="de-stage-note">
              <b>The design could not be opened.</b>
              <span>{failure}</span>
              <button type="button" className="de-btn" onClick={() => location.reload()}>
                <Icon name="refresh" />
                Try again
              </button>
            </div>
          )}
        </main>
        <aside className="de-panel de-right" hidden={!rightOpen}>{status !== "ready" ? null : commentsOpen ? <CommentsPanel /> : <Inspector />}</aside>
      </div>
      {sending && <SendDialog makerName={makerName} onSend={actions.sendBack} />}
      {figmaOpen && <FigmaDialog />}
      <ContextMenu />
      <input
        ref={imageInput}
        type="file"
        hidden
        multiple
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,application/json,.json"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) void ctl.importFiles(files);
        }}
      />
      <textarea ref={trap} className="de-trap" aria-hidden tabIndex={-1} readOnly={false} />
    </div>
  );
}
